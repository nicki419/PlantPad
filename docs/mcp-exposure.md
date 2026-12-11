# Exposing the MCP server: Cloudflare Tunnel path

Chosen path for making the PlantPad MCP server reachable from the internet.
Inventory of what existed before (stdio-only, no listener, no container) and the
constraints behind each decision are in [`mcp-deployment.md`](mcp-deployment.md);
this note is the deployed shape, how to operate it and how to verify it.

## 1. Decision

**Cloudflare Tunnel (DockFlare-managed) → `plantpad-mcp:3100`, with the PlantPad
bearer token as the only authentication gate at the origin.** No reverse-proxy
fallback (Caddy/Nginx) is needed: the tunnel already terminates TLS at the
Cloudflare edge, publishes no origin port, and is the same mechanism that serves
`plantpad.dreamsasi.de` today.

Cloudflare **Access is applied as an explicit bypass app**, not as an SSO
policy. That is deliberate, not an oversight:

- MCP clients (Claude Code, Cursor, agent bridges) speak JSON-RPC over HTTP and
  cannot follow a `302` to `dreamsaside.cloudflareaccess.com`, so an interactive
  Access policy makes the endpoint unusable for every client.
- A service-token policy (`CF-Access-Client-Id` / `CF-Access-Client-Secret`)
  would work, but it is a second credential that every client config must carry
  next to the PlantPad token, and it cannot express the product requirement:
  the 4-hour session is minted by PlantPad's own login page.
- The acceptance condition — "the setup must not remove the need for PlantPad
  session auth" — is met by keeping the origin strict: `/mcp` answers `401`
  (with `WWW-Authenticate: Bearer`) for every request that does not carry a
  valid `kind='mcp'` token, bypass app or not.

If every client in scope later supports custom headers, tighten the hostname by
setting `dockflare.access.group` to a service-token group — the origin needs no
change, and the bypass app is what you replace. WAF rate limiting on the zone
would need a token with Zone→WAF:Edit (the DockFlare container's token does not
have it), so it is not part of this setup.

## 2. Topology

```
MCP client ──https──► Cloudflare edge (TLS, plantpad-mcp.dreamsasi.de)
                       │  Access app: bypass (no IdP) — deliberate, see §1
                       ▼
             cloudflared-agent-DockFlare-Tunnel
                       │  ingress: plantpad-mcp.dreamsasi.de → http://plantpad-mcp:3100
                       ▼
             plantpad-mcp container (cloudflare-net, no published port)
               /mcp      → 401 without a PlantPad bearer token
               /healthz  → liveness, no auth, no data
                       │  Bearer validation
                       ▼
             plantpad container (http://plantpad:3000/api/auth/session)
```

- `plantpad-mcp` shares the live `/data` bind, so MCP writes are the rows and
  files the web app serves — there is no second copy of the data.
- The MCP container is on `cloudflare-net` only (for cloudflared and for the
  `plantpad:3000` introspection call). It publishes **no** host port: nothing on
  the host, the LAN or 127.0.0.1 can reach `:3100`.
- Upstream port `3100` (not `3000`) so a misrouted rule can never hit the web
  app.

## 3. What is deployed from the repository

| Piece | Where | Notes |
|---|---|---|
| Image target `mcp` | `Dockerfile` (`FROM runtime AS mcp`) | Inherits the pinned PlantUML jars, JRE and `backend/requirements.txt`; adds `mcp_server/` + its requirements |
| Dependency pin | `deploy/mcp/constraints.txt` | `mcp<1.28`, `starlette<0.42` — keeps the MCP image on the same ASGI stack as the web app (FastAPI 0.115.6 pins `starlette<0.42`; `mcp>=1.28` pulls `starlette 1.10`) |
| Service `plantpad-mcp` | `docker-compose.host.yml` | No `ports:`, `no-new-privileges`, healthcheck on `/healthz`, `depends_on: plantpad`, `dockflare.*` labels |
| Tunnel rule + Access app | DockFlare labels on that service | `plantpad-mcp.dreamsasi.de → http://plantpad-mcp:3100`, group `public-default-bypass` (explicit) |

Image contents worth knowing: `/app/mcp_server` (on `PYTHONPATH`) plus
`/app/backend/app`, because `plantpad_mcp.plantpad.backend_dir()` looks for
`REPO_ROOT/backend/app/config.py`. The MCP stage therefore copies `backend/app`
to `/app/backend/app`, while the web stage keeps its copy at `/app/app`.

## 4. Configuration

Set in `docker-compose.host.yml` (explicit `environment:` list — no `env_file`,
so the service cannot see web-app secrets):

| Variable | Value | Why |
|---|---|---|
| `PLANTPAD_MCP_TRANSPORT` | `http` | Streamable HTTP instead of stdio |
| `PLANTPAD_MCP_HOST` / `PLANTPAD_MCP_PORT` | `0.0.0.0` / `3100` | Listen inside the container only |
| `PLANTPAD_MCP_PUBLIC_URL` | `https://plantpad-mcp.dreamsasi.de` | Canonical URL in responses/metadata |
| `PLANTPAD_MCP_STORAGE_ROOT` | `/data` | Same bind as live |
| `PLANTPAD_MCP_RENDER_OUTPUT_DIR` | `/data/renders` | Renders land where the app looks |
| `PLANTPAD_MCP_INTROSPECT_URL` | `http://plantpad:3000/api/auth/session` | Bearer validation, no shared secret |
| `PLANTPAD_MCP_SESSION_TTL_SECONDS` | `14400` | Must equal `PLANTPAD_SESSION_TTL_SECONDS`; the web app is the authority |
| `PLANTPAD_MCP_ALLOWED_HOSTS` | `plantpad-mcp.dreamsasi.de,plantpad-mcp:3100,127.0.0.1:3100` | DNS-rebinding protection; unknown `Host` → `421` |
| `PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS` | `30` | Stays well under the tunnel's ~100 s idle timeout |
| `PLANTPAD_MCP_MAX_SOURCE_BYTES` | `1048576` | 1 MiB ceiling on submitted source |
| `PLANTPAD_PLANTUML_JAR_PATH` / `_JAR_DIR` / `PLANTPAD_JAVA_BINARY` | image defaults | Same renderer as the app |

Deliberately **not** set: `PLANTPAD_MCP_USER_ID` (the caller is the token
owner, never a fixed account), `PLANTPAD_JWT_SECRET` (tokens are validated by
introspection, not signature), and every OAuth/SMTP/Signal/R2 secret.

### Secrets

The MCP service needs **no** new secret. The two credentials in play are:

- **PlantPad bearer token** — minted per user in the web UI (Settings → MCP
  access), 4 h TTL, revoked server-side. It lives only in the MCP client's
  config on the user's machine; the server never stores it in plaintext
  (`sha256` lookup in `sessions`).
- **Cloudflare tunnel credential** — already held by DockFlare
  (`~/.hermes/secrets/dockflare_master.key`, mode 600, and the tunnel token
  inside the `cloudflared-agent-DockFlare-Tunnel` container). Nothing new is
  written by this setup, and the Cloudflare API token stays inside the
  `dockflare` container (see the `dockflare` skill).

## 5. Deploying

```bash
cd /home/hermes/projects/PlantPad
docker compose -f docker-compose.host.yml build plantpad-mcp   # image plantpad-mcp:local
docker compose -f docker-compose.host.yml up -d plantpad-mcp
docker compose -f docker-compose.host.yml ps plantpad-mcp      # (healthy) after ~20 s
```

The `dockflare.*` labels create the tunnel ingress, the DNS record and the
Access app within ~5–15 s of the container starting. Nothing is published to the
host.

**Build-target hazard (fixed in `3789d16`).** The Dockerfile's last stage is
what a bare `docker build .` / `build: .` produces. Adding `FROM runtime AS mcp`
made that the MCP image, so `docker compose build plantpad` silently re-tagged
`plantpad:local` with a container that runs `python -m plantpad_mcp`, and the
next `up` replaced the live web app. Every compose file now passes
`target: runtime` explicitly for the web service, and a final
`FROM runtime AS web` stage keeps `runtime` as the default. Check what you are
about to start with
`docker inspect --format '{{.Config.Cmd}}' plantpad:local` — it must be
`uvicorn app.main:app ...`, not `python -m plantpad_mcp`.

The web app must also be at least `dde4d71` (4-hour server-side sessions and the
`kind='mcp'` mint endpoint): the MCP container validates tokens by calling
`/api/auth/session`, so an older web container turns every valid token into
`401`.

## 6. Verifying (from outside the LAN)

```bash
# 1. the container answers locally, on the container network only
docker exec plantpad-mcp curl -fsS http://127.0.0.1:3100/healthz
ss -ltn | grep 3100            # must print nothing on the host

# 2. the rule exists and points at the right upstream
dockflare rules | grep mcp

# 3. DNS + edge: probe the way an internet client does, not from the LAN
IP=$(curl -s -H 'accept: application/dns-json' \
  'https://cloudflare-dns.com/dns-query?name=plantpad-mcp.dreamsasi.de&type=A' \
  | python3 -c "import json,sys;print([a['data'] for a in json.load(sys.stdin)['Answer'] if a['type']==1][0])")
curl -sS -o /dev/null -w '%{http_code}\n' --resolve "plantpad-mcp.dreamsasi.de:443:$IP" \
  https://plantpad-mcp.dreamsasi.de/healthz          # 200 {"ok":true,...}

# 4. the gate: no token → 401 + WWW-Authenticate, never a 200 or an Access 302
curl -sS -D - -o /dev/null --resolve "plantpad-mcp.dreamsasi.de:443:$IP" \
  -X POST https://plantpad-mcp.dreamsasi.de/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | head -5

# 5. the happy path: token minted at Settings → MCP access in the web UI
curl -sS --resolve "plantpad-mcp.dreamsasi.de:443:$IP" -X POST https://plantpad-mcp.dreamsasi.de/mcp \
  -H "authorization: Bearer $PLANTPAD_MCP_TOKEN" \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```

Expected: step 1 `{"ok":true,...}`, step 3 `200`, step 4 `401` with
`www-authenticate: Bearer`, step 5 an MCP `initialize` result. Expiry/logout
behaviour and the full auth contract are in
[`web-sessions.md`](web-sessions.md); the full end-to-end checklist (with the
observed results), troubleshooting and known limitations are in
[`mcp-e2e-runbook.md`](mcp-e2e-runbook.md).

`deploy/mcp/verify.sh` runs steps 3–5 (plus the DNS, host-port and DockFlare
checks) in one pass, with an optional token argument.

### Observed on 2026-12-04 (deployed)

| Check | Result |
|---|---|
| `dockflare rules` | `plantpad-mcp.dreamsasi.de / active docker public-default-bypass http://plantpad-mcp:3100` |
| Access app | `plantpad-mcp.dreamsasi.de` `self_hosted`, only policy `DockFlare-Default-Public-Access-Bypass` (`bypass`, `everyone`) — scoped to this hostname; `plantpad.dreamsasi.de` still `personal` (allow `niklas.braun30419@gmail.com`) |
| DNS (DoH via 1.1.1.1) | `plantpad-mcp.dreamsasi.de → 104.21.3.16 / 172.67.130.8` |
| `GET /healthz` through the edge | `200 {"ok":true,"server":"plantpad","version":"0.1.0"}` |
| `POST /mcp` no token | `401`, `www-authenticate: Bearer`, `{"detail":"Invalid or expired session"}`, no Access redirect |
| `POST /mcp` garbage token | `401` |
| `POST /mcp` with a real `kind='mcp'` token | `200` `initialize` (`serverInfo: plantpad`) and `200` `tools/list` (11 tools) |
| logout, then replay the same token | `200 {"ok":true,"revoked":true}` → next `/mcp` request `401` |
| Host port `3100` | nothing listening (`ss -ltn` empty); `docker port plantpad-mcp` empty |
| Images | `plantpad-mcp:local` = `c6fef9b41050`, `plantpad:local` = `bfdf4f8a471b` (runtime, `uvicorn app.main:app`) |


## 7. Residual risk / limitations

- **The edge does not authenticate.** Anyone on the internet can reach `/mcp`
  and `/healthz`; the only thing standing between them and the data is the
  origin's `401`. Treat "the origin returns 401 for unauthenticated requests"
  as a release gate, not a nice-to-have — a bypass app plus a regression that
  skips the token check would be an open MCP endpoint.
- `/healthz` is unauthenticated by design and must never return data beyond
  `{"ok": true, "server": ..., "version": ...}`.
- Cloudflare drops idle streams at ~100 s, so keep render timeouts under that
  (`PLANTPAD_MAX_RENDER_SECONDS` / `PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS`).
- No WAF rate limit is applied (token scope); rely on Cloudflare's defaults and
  the 1 MiB body ceiling.
- Two containers write `auth.db` (web + MCP). SQLite is not in WAL mode with a
  5 s busy timeout, so keep MCP transactions short.
- Host-header allowlist: a client that rewrites `Host` gets `421`; the tunnel
  preserves the public hostname, so no action is needed for normal use.

## 8. Rollback

```bash
cd /home/hermes/projects/PlantPad
docker compose -f docker-compose.host.yml stop plantpad-mcp
dockflare unexpose 'plantpad-mcp.dreamsasi.de|' --force   # removes ingress + DNS + Access app
```

Stopping the container alone puts the rule in `pending_deletion` for its grace
period (8 h by default) and leaves DNS + Access in place; `unexpose --force` is
the immediate, complete removal. The web app and its data are untouched either
way.
