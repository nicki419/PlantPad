# MCP end-to-end runbook

How the public PlantPad MCP endpoint is wired, how to prove it works from the
internet, and what to do when it does not. Written from the live deployment on
2026-12-04; the exposure decision itself is in
[`mcp-exposure.md`](mcp-exposure.md), the auth contract in
[`mcp-http-auth.md`](mcp-http-auth.md) and
[`web-sessions.md`](web-sessions.md).

## 1. Public endpoints

| URL | What answers | Authentication |
|---|---|---|
| `https://plantpad-mcp.dreamsasi.de/mcp` | `plantpad-mcp` (streamable HTTP, JSON-RPC) | PlantPad `kind='mcp'` bearer token, per request |
| `https://plantpad-mcp.dreamsasi.de/healthz` | the same container | none, returns `{"ok":true,"server":"plantpad","version":"…"}` |
| `https://plantpad.dreamsasi.de` | web UI + `/api/*` | Cloudflare Access (Google SSO) **then** a PlantPad session |
| `http://127.0.0.1:13000` (host only) | the same web app, origin leg | PlantPad session; used for debugging, never published |

An MCP client only ever needs the first URL and a token. The token is minted in
the web UI: **Settings → MCP access → Create MCP session token**. It is shown
once, valid for **4 hours by default** (or the lifetime chosen in the
**Token lifetime** selector / `{"ttl_seconds": N}` body, up to 366 days), and
revoked by logout or by `DELETE /api/auth/sessions/{id}`.

## 2. Topology

```
MCP client ──https──► Cloudflare edge (plantpad-mcp.dreamsasi.de, Access app: bypass)
                        │
                        ▼
              cloudflared-agent-DockFlare-Tunnel
                        │  ingress: plantpad-mcp.dreamsasi.de → http://plantpad-mcp:3100
                        ▼
              plantpad-mcp  (cloudflare-net, no published port)
                /mcp      → 401 without a valid kind='mcp' bearer
                /healthz  → liveness only
                        │  GET http://plantpad:3000/api/auth/session
                        ▼
              plantpad  (web app, 127.0.0.1:13000 → :3000 on the host)
```

- Both containers share `/home/hermes/projects/PlantPad/data` → `/data`, so MCP
  writes are the rows and files the web app serves.
- `plantpad-mcp` publishes **no** host port. `docker compose ps` shows
  `3000/tcp, 3100/tcp` in the PORTS column because the image `EXPOSE`s them;
  `docker port plantpad-mcp` and `ss -ltn | grep 3100` must both be empty.
- The edge does **not** authenticate. Whatever the Access app does, the origin's
  `401` is the only thing standing between the internet and the data. Treat
  "unauthenticated `/mcp` returns 401" as a release gate.

## 3. Configuration

Set in `/home/hermes/projects/PlantPad/docker-compose.host.yml` (web service
uses `env_file: .env`; the MCP service has an explicit `environment:` list and
deliberately **no** `env_file`, so it never sees OAuth/SMTP/Signal/JWT secrets).

| Variable | Where | Value / default | Why it matters |
|---|---|---|---|
| `PLANTPAD_MCP_TRANSPORT` | MCP | `http` | streamable HTTP instead of stdio |
| `PLANTPAD_MCP_HOST` / `_PORT` | MCP | `0.0.0.0` / `3100` | listens inside the container only |
| `PLANTPAD_MCP_PUBLIC_URL` | MCP | `https://plantpad-mcp.dreamsasi.de` | canonical URL in metadata |
| `PLANTPAD_MCP_INTROSPECT_URL` | MCP | `http://plantpad:3000/api/auth/session` | where tokens are validated |
| `PLANTPAD_MCP_SESSION_TTL_SECONDS` | MCP | `14400` | default session age cap / guard; an introspected `ttl_seconds` larger than this is honoured |
| `PLANTPAD_MCP_ALLOWED_HOSTS` | MCP | `plantpad-mcp.dreamsasi.de,plantpad-mcp:3100,127.0.0.1:3100` | DNS-rebinding guard; unknown `Host` → `421` |
| `PLANTPAD_MCP_MAX_SOURCE_BYTES` | MCP | `1048576` | request body ceiling |
| `PLANTPAD_APP_URL` | web | `https://plantpad.dreamsasi.de` | derives the cookie `Secure` flag |
| `PLANTPAD_JWT_SECRET` | web | in `.env` | signs web **and** MCP tokens |
| `PLANTPAD_SESSION_TTL_SECONDS` | web | unset → `14400` | default session lifetime (web and bodyless MCP mints); fallback for legacy rows |
| `PLANTPAD_MCP_TOKEN_MAX_TTL_SECONDS` | web | unset → `31622400` | ceiling for a chosen MCP token lifetime (366 days) |
| `PLANTPAD_SESSION_COOKIE_SECURE` | web | unset → derived from `PLANTPAD_APP_URL` | override only for plain-http debugging |

Quick checks:

```bash
docker exec plantpad    printenv | grep -E 'APP_URL|JWT_SECRET|SESSION'   # names only in shared logs
docker exec plantpad-mcp printenv | grep PLANTPAD_MCP
docker inspect plantpad --format '{{json .Config.Cmd}}'      # ["uvicorn","app.main:app",…]
docker inspect plantpad-mcp --format '{{json .Config.Cmd}}'  # ["python","-m","plantpad_mcp","--transport","http"]
```

If `plantpad:local` runs `python -m plantpad_mcp`, the wrong build target was
deployed — see §7.

## 4. Tunnel, DNS and Access

The tunnel rule and the Access app both come from the `dockflare.*` labels on
the `plantpad-mcp` service, so they are recreated automatically on any host that
starts that container.

| Piece | Value | How to check |
|---|---|---|
| Tunnel | `DockFlare-Tunnel` (`8ecb6bea-…`), cloudflared container `cloudflared-agent-DockFlare-Tunnel` | `dockflare tunnels` |
| Ingress | `plantpad-mcp.dreamsasi.de → http://plantpad-mcp:3100` (service is container DNS on `cloudflare-net`) | `dockflare rules \| grep mcp` |
| DNS | proxied A/AAAA for `plantpad-mcp.dreamsasi.de` | DoH query, §6 step 1 |
| Access app | `plantpad-mcp.dreamsasi.de`, `self_hosted`, one policy: **bypass** (`DockFlare-Default-Public-Access-Bypass`) | Cloudflare dashboard → Zero Trust → Access → Applications |
| Web app Access | `plantpad.dreamsasi.de`, policy `personal` (allow `niklas.braun30419@gmail.com`, Google IdP) | same |

Why a bypass: MCP clients cannot follow a `302` to
`dreamsaside.cloudflareaccess.com`, and a service-token policy would add a
second credential to every client. The runtime gate is the origin `401`. The
bypass group is scoped to this one hostname; `plantpad.dreamsasi.de` keeps its
`personal` policy. Do not add `plantpad.*` to a bypass group — that app is
protected at the edge on purpose.

## 5. Session lifetime behaviour

| Thing | Behaviour |
|---|---|
| Lifetime | web sessions: exactly 4 h: `created_at + PLANTPAD_SESSION_TTL_SECONDS` (14400 s). MCP tokens: chosen at mint (`ttl_seconds`, default 4 h, up to 366 days); `sessions.ttl_seconds` stores the row's lifetime. No sliding renewal. |
| Authority | the `sessions` row, not the JWT `exp`. Every request re-checks `sha256(token)`, `revoked_at`, `expires_at` and `created_at + COALESCE(ttl_seconds, PLANTPAD_SESSION_TTL_SECONDS)`. |
| Web cookie | `plantpad_session`, `HttpOnly; SameSite=Lax; Secure`, `Max-Age=14400`; `plantpad_csrf` is the only JS-readable cookie. |
| MCP token | same JWT format with `kind='mcp'`; accepted only as `Authorization: Bearer`, never as a cookie; `kind='web'` is rejected on `/mcp`. |
| CSRF | cookie-authenticated `POST/PUT/PATCH/DELETE /api/*` need `X-CSRF-Token` = `plantpad_csrf`; bearer requests and pre-auth endpoints are exempt. |
| Logout | revokes the row (`revoked_at`) and clears cookies; the old cookie/token gets `401` on the next request. |
| Expiry | `401 {"detail":"Session expired"}` on `/api/auth/session`; `/mcp` returns the generic `401 {"detail":"Invalid or expired session"}` so a caller cannot tell expired from revoked. |
| Introspection outage | `/mcp` returns `503 {"detail":"Authentication service unavailable"}` instead of 401, so an outage is not reported as a bad credential. |
| Pruning | expired/revoked rows are pruned opportunistically at login using each row's own `ttl_seconds` (COALESCE `PLANTPAD_SESSION_TTL_SECONDS`); a year-long MCP row survives later logins until its own lifetime ends. |

## 6. End-to-end checklist

Run from a machine outside the LAN. Step 0 is the human Google sign-in; every
other step can be scripted (step 2 needs a signed-in browser).
`deploy/mcp/verify.sh` automates steps 1, 3 and the `initialize` half of step 7
and was run as the final gate; the rest is `curl`.

**Observed 2026-12-04 12:19–12:27 UTC** (edge reached through Cloudflare DoH with
`--resolve`, so a LAN override could not mask a broken tunnel).

| # | Step | Expected | Observed |
|---|---|---|---|
| 0 | Operator: open `https://plantpad.dreamsasi.de` and sign in (Access → Google, then PlantPad → Google) | app loads, `plantpad_session` is `HttpOnly` | **operator step** — not executed by the agent (no Google credentials). The same login form and session path were exercised in a real headless Chromium against the same build (§ "verification without the SSO click") |
| 1 | `GET https://plantpad-mcp.dreamsasi.de/healthz` | `200 {"ok":true,…}` | `200 {"ok":true,"server":"plantpad","version":"0.1.0"}` |
| 2 | In the web UI: Settings → MCP access → *Create MCP session token* | token shown once, "Expires" 4 h ahead, not stored in `localStorage`/`sessionStorage` | 200-char token, `Expires 04/12/2026, 16:26:02` (minted 12:26:02 UTC), storage keys unchanged |
| 3 | `POST /mcp` with no credential | `401` + `WWW-Authenticate: Bearer`, no Access redirect | `401`, `www-authenticate: Bearer`, `{"detail":"Invalid or expired session"}`, `cache-control: no-store` |
| 4 | `POST /mcp` with a garbage token | `401` | `401` |
| 5 | `POST /mcp` with a `kind='web'` session JWT replayed as bearer | `401` | `401` |
| 6 | `GET`/`DELETE`/`PUT /mcp` without a token | `401` | `401`, `401`, `401` |
| 7 | `POST /mcp` `initialize` + `tools/list` + `tools/call` with the UI-minted token | `200`, 11 tools, tool result as the token owner | `200` (`serverInfo: plantpad`), `200` (11 tools), `200` (`list_projects` returned the owner's projects) |
| 8 | `GET /api/auth/session` with that token as bearer (no cookie) | `200`, `kind:"mcp"`, `auth_via:"bearer"`, `ttl_seconds:14400` | same, `remaining_seconds` 143xx |
| 9 | Logout with the bearer (`POST /api/auth/logout`), then `/mcp` again | `{"ok":true,"revoked":true}` then `401` | `200 {"ok":true,"revoked":true}` then `401` |
| 10 | Expiry proof: backdate the row (`UPDATE sessions SET created_at = now-5h WHERE id=…`), then use the token | `401` despite the JWT still being valid | `/api/auth/session` `401 {"detail":"Session expired"}`; `/mcp` `401` |
| 11 | Web cookie logout, replay the old cookie | `{"ok":true,"revoked":true}` then `401` | same |
| 12 | `Host: evil.example` at the edge | rejected | `403` from Cloudflare; unknown `Host` at the origin would be `421` |
| 13 | Host port 3100 | nothing listening | `ss -ltn` empty, `docker port plantpad-mcp` empty |
| 14 | Token leakage in container logs | none | 0 occurrences in `docker logs plantpad-mcp` and `docker logs plantpad` |
| 15 | Unauthenticated `/api/*` at the public app host | not served | `302` to `dreamsaside.cloudflareaccess.com` (Access), no app data |

Gotchas worth knowing when you re-run it:

- The web app's own login is **Google/Microsoft OAuth**. The only account on
  this install (`niklas.braun30419@gmail.com`) has **no password**, so
  `POST /api/auth/login` answers `401 Invalid credentials` for it by design.
- `docker compose ps` shows `3100/tcp` for `plantpad-mcp` — that is `EXPOSE`,
  not a published port. Use `docker port` to check.
- `/.well-known/cloudflare-access-protected-resource` answers `200` on
  `plantpad-mcp.dreamsasi.de`; it is Cloudflare's own metadata document, not app data.
- `/mcp/` (trailing slash) is also routed and still requires a token (`401`).

### Verification without the SSO click

An automation cannot complete the Google sign-in, so the session path is
exercised two ways that do not need a password:

```bash
# 1) mint a web session server-side (same helper the OAuth callbacks use)
docker exec -e PYTHONPATH=/app plantpad python - <<'PY'
from app.auth import create_session
from app.database import get_db
with get_db() as conn:
    token, exp, ttl = create_session(conn, 1, 'web', 'runbook-check')
open('/tmp/session.token', 'w').write(token)
print('expires', exp.isoformat(), 'ttl', ttl)
PY
docker cp plantpad:/tmp/session.token /tmp/session.token
curl -sS -b "plantpad_session=$(cat /tmp/session.token)" http://127.0.0.1:13000/api/auth/session
```

Set that value as the `plantpad_session` cookie for `plantpad.dreamsasi.de` in a
browser (or for `127.0.0.1:13000` when testing the origin) and the app opens
straight into `/projects`; Settings → MCP access then mints a token through the
real UI, CSRF wrapper included. Delete the row when you are done. Never put a
real password into the browser tool and never mint sessions for anyone but the
account you are debugging.

## 7. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Every `/mcp` call is `401`, even with a fresh token | web container older than `dde4d71` (no `/api/auth/session` bearer support), or `PLANTPAD_JWT_SECRET` unset | rebuild/restart the web app on a current `main`; check `GET /healthz` on the app and `/api/auth/session` with the token against `http://127.0.0.1:13000` |
| `503 {"detail":"Authentication service unavailable"}` | the MCP container cannot reach `http://plantpad:3000/api/auth/session` (web down, wrong network, DNS) | `docker exec plantpad-mcp curl -fsS http://plantpad:3000/api/health`, then `docker exec plantpad-mcp curl -sS -H 'Authorization: Bearer <token>' http://plantpad:3000/api/auth/session`; both containers must be on `cloudflare-net` |
| `/mcp` returns `421` | request `Host` not in `PLANTPAD_MCP_ALLOWED_HOSTS` | add the hostname to the list and restart the container; normal tunnel traffic keeps `Host: plantpad-mcp.dreamsasi.de` |
| Public URL returns `502`/`1033` | tunnel rule missing or the container is down | `dockflare rules \| grep mcp`, `docker ps \| grep plantpad-mcp`, `docker logs cloudflared-agent-DockFlare-Tunnel` |
| Public MCP URL redirects to `cloudflareaccess.com` | the bypass app was replaced by an SSO policy | `dockflare access plantpad-mcp.dreamsasi.de --bypass` (or restore the `dockflare.access.group` label and let DockFlare reconcile) |
| `plantpad.dreamsasi.de` serves something that is not PlantPad, or `docker compose build plantpad` breaks the app | the Dockerfile's default stage became `mcp` | every compose file must pass `target: runtime`; check `docker inspect plantpad --format '{{.Config.Cmd}}'` is `uvicorn app.main:app` |
| Web login returns to the login page immediately | cookie rejected: `Secure` cookie over `http://`, `PLANTPAD_APP_URL` wrong, or a session minted before the 4 h migration | use the https URL; check `PLANTPAD_APP_URL`; sign in again (old 30-day cookies are invalid by design) |
| `403 {"detail":"CSRF token missing or invalid"}` on mint/logout | posting with a cookie but no `X-CSRF-Token` | send `plantpad_csrf` from the GET `/api/auth/csrf` response as the header |
| Token works in `curl` but not in the MCP client | client sends it as a query parameter or cookie, or adds its own `Host` | use `Authorization: Bearer <token>` against `https://plantpad-mcp.dreamsasi.de/mcp` |
| Long renders fail at ~100 s | Cloudflare idle timeout | keep `PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS` (30 s) and the app's `PLANTPAD_MAX_RENDER_SECONDS` (20 s) below it |
| Sessions vanish for everyone after a deploy | `PLANTPAD_SESSION_TTL_SECONDS` lowered, or the migration ran | expected: the cap is absolute, and pre-migration cookies are invalid; everyone signs in once |

Useful commands:

```bash
docker logs --tail=100 plantpad-mcp
docker exec plantpad-mcp curl -sS http://127.0.0.1:3100/healthz
docker exec plantpad  curl -sS http://127.0.0.1:3000/api/health
docker exec plantpad  python -c 'import sqlite3;print(*sqlite3.connect("/data/auth.db").execute("select id,kind,created_at,expires_at,ttl_seconds,revoked_at from sessions order by id desc limit 10").fetchall(),sep="\n")'
dockflare rules | grep -E '^(mcp|plantpad)\.'
bash deploy/mcp/verify.sh <token>
```

The container images do not ship the `sqlite3` CLI, hence the Python one-liner;
`docker cp` a script if you need something longer.

## 8. Known limitations

- **The edge does not authenticate `/mcp`.** Anyone can reach the endpoint; the
  origin `401` is the gate. A regression that skips the token check would make
  it an open MCP endpoint.
- **The interactive login cannot be automated.** `plantpad.dreamsasi.de` is
  behind Cloudflare Access with a Google IdP and the only account has no
  password, so a human must complete the sign-in. This runbook's step 0 is that
  human step; everything after the cookie is covered by automation.
- `/healthz` is public and must never return more than `ok`/`server`/`version`.
- Cloudflare drops idle streams at ~100 s (keep render timeouts below it).
- No WAF rate limit on the MCP hostname (the DockFlare token lacks Zone→WAF:Edit).
- Two containers write `auth.db` (web + MCP). SQLite is not in WAL mode with a
  5 s busy timeout — keep MCP transactions short.
- `plantpad-mcp` runs as root with the live `/data` bind, like the web container.
- A token is displayed once; there is no "show existing token" endpoint. Losing
  it means minting a new one (the old one stays valid until it expires, unless
  revoked under Settings → Sessions / `DELETE /api/auth/sessions/{id}`).
- `docker compose ps` misleadingly shows `3100/tcp`; the port is not published.

## 9. Deploy and rollback

See [`mcp-exposure.md`](mcp-exposure.md) §5 and §8. Short form:

```bash
cd /home/hermes/projects/PlantPad
docker compose -f docker-compose.host.yml build plantpad-mcp
docker compose -f docker-compose.host.yml up -d plantpad-mcp
bash deploy/mcp/verify.sh            # edge, no token

# rollback
docker compose -f docker-compose.host.yml stop plantpad-mcp
dockflare unexpose 'plantpad-mcp.dreamsasi.de|' --force
```
