# MCP server: current deployment and exposure target

Inventory taken 2026-12-04 on the dreamsasi host, so the exposure work starts
from facts instead of assumptions. Nothing in this note is deployed yet: the MCP
server still speaks **stdio only** and has no listener, container or unit.

## 1. What runs today

| Concern | Reality |
|---|---|
| Start command | `python -m plantpad_mcp` (or the `plantpad-mcp` console script), always with `--storage-root` |
| Who starts it | The **MCP client** itself. Each client spawns its own process; there is no daemon. On this host that is Hermes' MCP bridge, three live children under uid `hermes`: `/home/hermes/projects/PlantPad/mcp_server/.venv/bin/python -m plantpad_mcp --storage-root /home/hermes/projects/PlantPad/data` |
| Process manager | None. No systemd unit, no compose service, no restart policy. The lifetime is the client session |
| Transport | `stdio`. `--transport` accepts only `stdio` and rejects `http` explicitly (`mcp_server/plantpad_mcp/server.py`) |
| Listen host/port | None — nothing binds. `ss -ltn` shows no MCP port |
| TLS | None in the process. HTTP traffic would be plaintext; TLS is expected to terminate at the Cloudflare edge |
| Health endpoint | None. `--check` is a one-shot config dump, not a liveness route |
| Container image | The runtime image (`Dockerfile`) installs `backend/requirements.txt` and copies `backend/app` only. It does **not** contain `mcp_server/` or the `mcp` SDK, so the current image cannot run the MCP server |
| Data | Same `./data` bind mount as live (`/home/hermes/projects/PlantPad/data` → `/data`), so stdio-MCP edits already show up in the web app |
| Renderer | Container: `/opt/plantuml/plantuml.jar` (symlink to `jars/plantuml-pdf-1.2026.3.jar`) plus `jars/` with both pinned releases. Host: `/opt/plantuml` does not exist (`--check` reports `plantuml_jar_found: false`), so the host-run stdio server cannot render — a container is the only runtime with a working jar |

MCP SDK in the repo venv: `mcp 1.27.2`. That release already ships
`mcp/server/streamable_http.py`, `streamable_http_manager.py` and
`transport_security.py`, so streamable HTTP needs no SDK upgrade. The `<2` pin
exists because 2.x wants `starlette>=1.10` and FastAPI 0.115.6 pins
`starlette<0.42` (installed: `0.41.3`). The SDK already requires `uvicorn`,
`sse-starlette`, `pyjwt` and `python-multipart`, so the HTTP transport needs no
extra dependencies beyond `mcp_server/requirements.txt` — only an image stage
that installs it.

## 2. Authentication today

- MCP layer: **none**. Stdio access is whatever the OS user running the process
  can read; every call acts as `PLANTPAD_MCP_USER_ID` (default `1`).
- Web layer: a DB-backed session, **4 hours** (`PLANTPAD_SESSION_TTL_SECONDS`,
  default `14400`). The `plantpad_session` cookie is an HS256 JWT signed with
  `PLANTPAD_JWT_SECRET`, `httponly`, `samesite=lax`, plus `Secure` when
  `PLANTPAD_APP_URL` is https. Every request re-checks the `sessions` row
  (`token_hash`, `revoked_at`, `expires_at`, `created_at + TTL`), so logout and
  expiry are enforced server-side rather than trusted from the JWT claim.
  Cookie-authenticated writes need `X-CSRF-Token` (`plantpad_csrf`); bearer
  requests are exempt. Routes: `POST /api/auth/login`, `POST /api/auth/logout`,
  `GET /api/auth/session` (validation), `POST /api/auth/session/mcp-token`,
  `GET/DELETE /api/auth/sessions[/{id}]`, `GET /api/auth/me`, plus
  Google/Microsoft OAuth. See `docs/web-sessions.md`.
- Auth is on only when `PLANTPAD_JWT_SECRET` is set (`settings.auth_enabled`).

Consequences for the exposure work: the web session is already the 4-hour
session the MCP endpoint needs, and `POST /api/auth/session/mcp-token` mints a
`kind='mcp'` bearer token from that session. The MCP service validates it by
introspecting `GET /api/auth/session` (`session.kind` must be `mcp`), so it does
not need `PLANTPAD_JWT_SECRET` or any new shared secret. The server's single
fixed `user_id` still has to become per-session identity before more than one
person can use the HTTP endpoint.

## 3. Exposure today (the tunnel the MCP endpoint would join)

| Fact | Value |
|---|---|
| Tunnel | `DockFlare-Tunnel`, id `8ecb6bea-bcf5-42a1-8276-7c2bad715cf1`, healthy, managed by DockFlare v3.1.6 (`http://127.0.0.1:5000`) |
| Docker network | `cloudflare-net`, `172.24.0.0/16`, gateway `172.24.0.1`, external |
| Live rule | `plantpad.dreamsasi.de` → `http://plantpad:3000`, Access group `personal` (Google IdP, 4 h session, owner e-mail allowlist) |
| Origin reachability | container publishes only `127.0.0.1:13000→3000`; public traffic arrives through `cloudflared-agent-DockFlare-Tunnel` |
| New hostnames | DockFlare creates tunnel ingress + DNS + an Access app per `dockflare.hostname` label. Its fallback group is `public-default-bypass` (no IdP, no policy, 24 h) — never let an MCP host land on it by default |
| Certificates | Universal SSL covers `dreamsasi.de` and `*.dreamsasi.de` (one label). `plantpad-mcp.dreamsasi.de` is fine; a two-level name like `mcp.plantpad.dreamsasi.de` needs Total TLS |
| Current MCP hostname | `plantpad-mcp.dreamsasi.de` — proxied A/AAAA via DockFlare, Access app = bypass (see `docs/mcp-e2e-runbook.md`) |

## 4. Target routing shape

**Upstream the proxy/tunnel must target: `http://plantpad-mcp:3100`**
(streamable-HTTP endpoint at `/mcp`, liveness at `/healthz`), reachable only
inside `cloudflare-net`. No published host port in production; add
`127.0.0.1:13020:3100` only as a temporary debugging mapping — 13020 is free,
13000-13011 are taken by live and staging.

- Service/container name `plantpad-mcp` (so `http://plantpad-mcp:3100` resolves
  through Docker DNS, exactly like `http://plantpad:3000` does today).
- Port `3100` inside the container, not `3000`, so a misrouted rule can never
  hit the web app.
- Mount `./data:/data` read-write, same bind as live — the whole point is that
  MCP operations are the same rows and files the app serves. Data dir is
  root-owned with ACLs and the image runs as root, so a non-root service user
  would need matching ACLs.
- Build from the same repository with an extra stage that installs
  `mcp_server/requirements.txt` and copies `mcp_server/`, keeping the PlantUML
  jars and `backend/app` from the existing runtime stage.

**Public shape: `https://plantpad-mcp.dreamsasi.de/mcp`** (health:
`https://plantpad-mcp.dreamsasi.de/healthz`). A separate single-label hostname rather
than a path on `plantpad.dreamsasi.de`, because DockFlare rules are host-based
and a subpath would require the web app to reverse-proxy `/mcp` to another
container. Resulting DockFlare labels on the new service:

```yaml
labels:
  - "dockflare.enable=true"
  - "dockflare.hostname=plantpad-mcp.dreamsasi.de"
  - "dockflare.service=http://plantpad-mcp:3100"
  # explicit group, never the public-default-bypass fallback
  - "dockflare.access.group=mcp"        # service-token-only, see §5
  # or, if MCP clients cannot send service-token headers:
  # - "dockflare.access.group=public-default-bypass"
```

The MCP endpoint must keep working for non-browser clients, so **application
auth stays the primary gate**: an `Authorization: Bearer` header carrying the
MCP session token issued by the PlantPad web UI after login, 4 h TTL, revocable
server-side. Cloudflare Access is a second, optional layer on top.

*Implemented* as `plantpad-mcp` in `docker-compose.host.yml` plus the `mcp`
image target; runbook, verification commands and rollback are in
[`mcp-exposure.md`](mcp-exposure.md).

## 5. Cloudflare Tunnel / Zero Trust constraints

1. **Interactive SSO does not work for MCP clients.** Claude Code, Cursor and
   custom agents cannot complete a `302` to `dreamsaside.cloudflareaccess.com`.
   With an Access app in front, every client needs a Cloudflare service token
   sent as `CF-Access-Client-Id` / `CF-Access-Client-Secret` headers. Only use
   that if the clients in scope can set custom headers; otherwise put the
   hostname on bypass and let the Bearer token be the gate.
2. **Access is not the auth layer for the product requirement.** The 4-hour
   session has to be minted by PlantPad's own login page, so Access cannot be
   the only check — a bypassed or service-token path still reaches the origin.
3. **Do not trust identity headers from the origin side.** Anything on
   `cloudflare-net` can call `http://plantpad-mcp:3100` directly, so
   `Cf-Access-Authenticated-User-Email` and `X-Forwarded-*` are forgeable.
   Verify the RS256 `Cf-Access-Jwt-Assertion` against the team certs (same
   approach as `docs/cloudflare-token-access.md`) or, on the bypass path, trust
   only the Bearer token.
4. **Streaming and timeouts.** Streamable HTTP uses SSE for server-push, which
   passes the tunnel fine, but Cloudflare's proxied-request idle timeout is
   ~100 s. Render calls default to 30 s and are capped at
   `PLANTPAD_MAX_RENDER_SECONDS`, so keep them under 100 s; `json_response=true`
   is the simpler choice if no streaming is needed.
5. **Host-header validation.** `mcp`'s `TransportSecuritySettings` enables DNS
   rebinding protection by default and rejects unknown `Host` values, so
   `allowed_hosts` must include `plantpad-mcp.dreamsasi.de` (and the internal
   `plantpad-mcp:3100` for container health checks) or every proxied call fails
   with `421`.
6. **Body size.** Request limit is 1 MiB of PlantUML source, far under any
   Cloudflare plan limit; no upload configuration needed.
7. **Path scoping.** If a service-token Access app is used, scope it to `/mcp`
   and leave `/healthz` outside it so tunnel/uptime checks stay green.

## 6. Config vars the MCP service needs

Already understood by the server (`mcp_server/plantpad_mcp/config.py`):

| Variable | Value in the container |
|---|---|
| `PLANTPAD_MCP_STORAGE_ROOT` | `/data` |
| `PLANTPAD_MCP_RENDER_OUTPUT_DIR` | `/data/renders` |
| `PLANTPAD_MCP_LOG_LEVEL` | `INFO` (logs on stderr — stdout is protocol) |
| `PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS` | `30` |
| `PLANTPAD_MCP_MAX_SOURCE_BYTES` | `1048576` |
| `PLANTPAD_MCP_USER_ID` | must stop being a fixed `1` once HTTP auth lands |
| `PLANTPAD_PLANTUML_JAR_PATH` | `/opt/plantuml/plantuml.jar` |
| `PLANTPAD_PLANTUML_JAR_DIR` | `/opt/plantuml/jars` |
| `PLANTPAD_JAVA_BINARY` | `java` |

New variables the HTTP transport and session auth introduce (proposed names,
to be fixed by the two implementation cards):

| Variable | Purpose |
|---|---|
| `PLANTPAD_MCP_TRANSPORT` | `http` (alongside `stdio`) |
| `PLANTPAD_MCP_HOST` / `PLANTPAD_MCP_PORT` | `0.0.0.0` / `3100` |
| `PLANTPAD_MCP_PUBLIC_URL` | `https://plantpad-mcp.dreamsasi.de` — used for the OAuth/metadata URLs and Host allowlist |
| `PLANTPAD_MCP_SESSION_TTL_SECONDS` | `14400` — must equal `PLANTPAD_SESSION_TTL_SECONDS`, the value the web app actually enforces |
| `PLANTPAD_MCP_INTROSPECT_URL` | `http://plantpad:3000/api/auth/session` — Bearer validation against the web app; no signing secret needed |
| `PLANTPAD_ACCESS_TEAM_DOMAIN` / `PLANTPAD_ACCESS_AUD` | only if the Access assertion path is used; AUD is per-hostname, so `plantpad-mcp.dreamsasi.de` gets its own |

Secrets: the MCP service needs **no** Google/Microsoft/SMTP/Signal/R2
credentials. Give it an explicit `environment:` list rather than
`env_file: .env`, so `PLANTPAD_GOOGLE_CLIENT_SECRET`, `PLANTPAD_SMTP_PASS`,
`PLANTPAD_SIGNAL_*` and `PLANTPAD_JWT_SECRET` never reach it.

## 7. Constraints the exposure cards inherit

- **Fixed acting user.** `PLANTPAD_MCP_USER_ID` is baked into `ToolContext` and
  the backend bridge. Over HTTP every request must resolve the caller from its
  token before any ACL check, or all users share user 1's projects.
- **SQLite writers.** `backend/app/database.py` opens `sqlite3.connect(...)`
  with no WAL mode and the default 5 s busy timeout. Two containers writing
  `auth.db` is workable for this write volume but is the sharpest failure mode:
  a second writer plus a long transaction returns `database is locked`. Keep
  MCP transactions short, and prefer running the MCP HTTP process against the
  same `/data` mount rather than a copy.
- **Single global default project bootstrap.** The MCP bridge deliberately does
  not create the `My Diagrams` project; on an empty data dir the first tool call
  fails until the web app has initialised it. Start order matters in a fresh
  compose project.
- **Root-owned data.** `./data` is `root:root drwxrwxr-x+`, container runs as
  uid 0. Change one and the other breaks unless ACLs are updated too.
- **No health route yet.** `/healthz` has to be added; the web app's
  `/api/health` exists but leaks `data_dir` and sits behind Access, so it is not
  a substitute for the MCP liveness probe.

## 8. Verifying the target shape without changing anything

```bash
dockflare rules | grep -E 'plantpad|mcp'          # rules + Access groups
curl -s http://127.0.0.1:13000/api/health          # web origin alive
docker inspect plantpad --format '{{range .Config.Env}}{{println .}}{{end}}' | cut -d= -f1
ss -ltn | grep -E '130[0-2][0-9]'               # 13000-13011 taken, 13020 free
curl -sI https://plantpad.dreamsasi.de/ | head -1  # 302 -> cloudflareaccess.com
```

After the exposure card lands, the expected results are
`dockflare rules` showing `plantpad-mcp.dreamsasi.de -> http://plantpad-mcp:3100`,
`curl -s https://plantpad-mcp.dreamsasi.de/healthz` returning `{"ok":true,...}`,
`POST https://plantpad-mcp.dreamsasi.de/mcp` without a token returning `401`, and
`curl -s http://127.0.0.1:13020/healthz` failing unless the temporary debug
port mapping was added — the upstream is reachable through the tunnel and from
other containers on `cloudflare-net`, not from the host or the LAN.
