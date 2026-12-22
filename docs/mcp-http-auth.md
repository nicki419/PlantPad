# PlantPad MCP over HTTP

The streamable HTTP endpoint is `https://plantpad-mcp.dreamsasi.de/mcp` (no trailing
slash). `GET /healthz` is unauthenticated and reports `ok`, `server` and
`version`. It checks that the MCP process is serving requests, not that the
web app is reachable.

## Service configuration

Run `python -m plantpad_mcp --transport http` with this environment:

```bash
export PLANTPAD_MCP_TRANSPORT=http
export PLANTPAD_MCP_HOST=0.0.0.0
export PLANTPAD_MCP_PORT=3100
export PLANTPAD_MCP_PUBLIC_URL=https://plantpad-mcp.dreamsasi.de
export PLANTPAD_MCP_STORAGE_ROOT=/data
export PLANTPAD_MCP_RENDER_OUTPUT_DIR=/data/renders
export PLANTPAD_MCP_INTROSPECT_URL=http://plantpad:3000/api/auth/session
export PLANTPAD_MCP_SESSION_TTL_SECONDS=14400
export PLANTPAD_MCP_ALLOWED_HOSTS=plantpad-mcp.dreamsasi.de,plantpad-mcp:3100,127.0.0.1:3100
```

Leave `PLANTPAD_JWT_SECRET` and `PLANTPAD_MCP_USER_ID` out of the MCP service.
The web app is the session authority; the MCP service does not decode tokens or
read the sessions table. `PLANTPAD_MCP_INTROSPECT_TIMEOUT_SECONDS` defaults to
`5`; `PLANTPAD_MCP_JSON_RESPONSE` defaults to `true` (JSON responses for MCP
POSTs). The Host allowlist is used by the MCP transport, not `/healthz`.

Keep `PLANTPAD_MCP_SESSION_TTL_SECONDS` equal to the web app's
`PLANTPAD_SESSION_TTL_SECONDS` (both `14400`) as the default lifetime. On each
introspection the MCP service reads `session.ttl_seconds`: when it is a positive
integer larger than the env value (for example a 1-year MCP token), the larger
reported lifetime is honoured instead of shortening the token; a payload
without `ttl_seconds` (or with an invalid one) still uses the env value. The
service caps the deadline at `issued_at + max(env, reported ttl)`, so a forged
`expires_at` beyond that is still rejected — a smaller env value alone only
shortens sessions that lack a longer reported ttl.

## Request flow

1. Sign in to PlantPad. In **Settings → MCP access**, mint a token and copy it
   when shown; the UI only displays it once.
2. The client sends `Authorization: Bearer <token>` on every `/mcp` request,
   including initialization and tool discovery.
3. The MCP service forwards the bearer to `GET /api/auth/session`. The web app
   verifies the token and checks its DB-backed session for expiry or revocation.
4. The MCP service requires `session.kind == "mcp"` and enforces the earlier
   of `expires_at` and `issued_at + max(PLANTPAD_MCP_SESSION_TTL_SECONDS,
   session.ttl_seconds)`. The env value remains the default/upper guard for
   payloads without a reported `ttl_seconds`; an explicitly longer minted
   lifetime reported in `session.ttl_seconds` is honoured.
5. Each tool call uses the user returned by introspection for that request,
   including for project ACL checks. Decisions are not cached.

Cookies are not accepted on `/mcp`: browsers attach them automatically, which
creates a CSRF risk. Copying a browser session value into an Authorization
header does not work either; its `kind` is `web`.

| Status | Meaning |
|---|---|
| `200` | Public health response or a successful MCP JSON-RPC request with a valid token. |
| `401` | Missing, malformed, invalid, expired, revoked or wrong-kind session. `WWW-Authenticate: Bearer`; `{"detail":"Invalid or expired session"}`. |
| `503` | Introspection did not provide a usable decision (for example it timed out or returned an upstream error). `{"detail":"Authentication service unavailable"}`. |
| `421` | The MCP transport rejected a Host outside the configured allowlist. |

Auth errors use `Cache-Control: no-store`. They never reveal the bearer token,
upstream URL, upstream response body, exception text or the reason a session
was rejected.

## Curl checklist

Run from Bash. Set `WEB` to a web app URL you can reach directly with a PlantPad
bearer token, such as the local published port on the host. For the last check,
use a staging deployment and a disposable token, never the live database.

```bash
MCP=https://plantpad-mcp.dreamsasi.de
WEB=http://127.0.0.1:13000
LIST='{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
INIT='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'

mcp_post() {
  local payload=$1
  shift
  curl -si -H 'Accept: application/json, text/event-stream' \
    -H 'Content-Type: application/json' --data "$payload" "$@" "$MCP/mcp"
}

mcp_post "$LIST"                                      # 401, WWW-Authenticate: Bearer
mcp_post "$LIST" -H 'Authorization: Bearer not-valid' # 401, same body
curl -si "$MCP/healthz"                              # 200, ok: true

read -rsp 'Paste a token minted in Settings → MCP access: ' TOKEN; printf '\n'
mcp_post "$INIT" -H "Authorization: Bearer $TOKEN"    # 200, result.serverInfo.name: plantpad
mcp_post "$LIST" -H "Authorization: Bearer $TOKEN"    # 200, result.tools

# Log out the MCP session itself. Browser logout only revokes the browser session.
curl -si -X POST -H "Authorization: Bearer $TOKEN" "$WEB/api/auth/logout"
mcp_post "$LIST" -H "Authorization: Bearer $TOKEN"    # 401 immediately
unset TOKEN
```

On staging, set `MCP` and `WEB` to the staging URLs and `STAGING_DB` to the
staging web app's SQLite file. Mint a fresh disposable token for this check:

```bash
read -rsp 'Paste a new staging MCP token: ' TOKEN; printf '\n'
if [ -f "${STAGING_DB:?Set STAGING_DB to the staging auth.db}" ] && \
   SESSION_ID=$(curl -fsS -H "Authorization: Bearer $TOKEN" "$WEB/api/auth/session" \
     | jq -er '.session | select(.kind == "mcp") | .id | numbers') && \
   [[ $SESSION_ID =~ ^[0-9]+$ ]]; then
  mcp_post "$LIST" -H "Authorization: Bearer $TOKEN"  # 200 before backdating
  sqlite3 "$STAGING_DB" \
    "UPDATE sessions SET created_at='2020-01-01T00:00:00+00:00' WHERE id=$SESSION_ID AND kind='mcp';" && \
    mcp_post "$LIST" -H "Authorization: Bearer $TOKEN" # 401 even with expires_at unchanged
fi
unset TOKEN SESSION_ID
```

Finally, from the MCP runtime with the service environment above, run
`python -m plantpad_mcp --transport http --check`. It exits `0` and reports
`transport: "http"`, `user_id: null` and the effective `http` settings; it
makes no introspection call.
