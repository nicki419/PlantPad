# Web sessions and MCP tokens

PlantPad's web sessions last **four hours** and can be revoked. The same
`sessions` table backs the bearer tokens an MCP client uses, so
`plantpad-mcp.dreamsasi.de` can authenticate callers without sharing a signing
secret with the web app. MCP tokens default to the same four hours, but the
user can choose a lifetime at mint time (up to 366 days).

Everything below is implemented in `backend/app/auth.py`, `config.py`,
`database.py` and the CSRF middleware in `main.py`; the browser side lives in
`frontend/src/lib/csrf.ts` and `frontend/src/components/McpAccessPanel.tsx`.

## 1. What a session is

| Property | Value |
|---|---|
| Lifetime | `PLANTPAD_SESSION_TTL_SECONDS`, default **14400** (4 h). Web sessions always use this; MCP tokens default to it and may pick an explicit `ttl_seconds` at mint time up to `PLANTPAD_MCP_TOKEN_MAX_TTL_SECONDS` (default 366 days = 31622400 s) |
| Browser credential | `plantpad_session` cookie: JWT (HS256, `PLANTPAD_JWT_SECRET`), `HttpOnly`, `SameSite=Lax`, `Secure` when `PLANTPAD_APP_URL` is `https://` (override with `PLANTPAD_SESSION_COOKIE_SECURE`) |
| API credential | `Authorization: Bearer <token>` — the same JWT, accepted with no cookie |
| MCP credential | a `kind='mcp'` session minted from the web UI; identical format, so MCP clients need only the header |
| Server-side record | a `sessions` row: `user_id`, `token_hash` (SHA-256 of the token), `created_at`, `expires_at`, `kind`, `revoked_at`, `last_seen_at`, `user_agent`, `ttl_seconds` (the lifetime this row was minted with; NULL falls back to `PLANTPAD_SESSION_TTL_SECONDS`) |
| CSRF | `plantpad_csrf` cookie (readable by JS) + `X-CSRF-Token` header on cookie-authenticated unsafe requests |

The JWT carries `sub`, `iat`, `exp`, `jti` and `kind`. **The JWT expiry is not
the authority** — `resolve_session()` rejects the request when any of these is
true:

1. the signature, `sub`, `iat`, `exp` or `jti` is missing or invalid;
2. no `sessions` row matches `sha256(token)` (covers logout and revocation);
3. the row's `revoked_at` is set;
4. the row's `expires_at` has passed;
5. `created_at + row ttl_seconds` has passed (falling back to
   `PLANTPAD_SESSION_TTL_SECONDS` for legacy rows) — an absolute cap per row, so
   each session expires after the lifetime it was minted with; changing the
   default TTL affects new mints (and legacy rows without a stored value)
   rather than retroactively shortening existing rows;
6. the JWT's `kind` does not match the row's `kind`.

Rejections are `401` with `WWW-Authenticate: Bearer` and either
`{"detail": "Invalid session"}` or `{"detail": "Session expired"}`. Nothing
about the reason (row missing vs. revoked vs. expired) is exposed beyond that.

Expired and revoked rows are pruned opportunistically on login.

## 2. Endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/auth/login` | email + password → sets the session cookie, returns the user plus `csrf_token`, `expires_at`, `session_ttl_seconds` |
| `GET` | `/api/auth/csrf` | returns (and sets, if missing) the CSRF token for an existing session |
| `GET` | `/api/auth/session` | **session validation**: `200 {authenticated, user, session:{id, kind, auth_via, issued_at, expires_at, ttl_seconds, remaining_seconds}}` or `401` |
| `POST` | `/api/auth/session/mcp-token` | mints a new `kind='mcp'` bearer token. Optional JSON body `{"ttl_seconds": N}` with `1 <= N <= PLANTPAD_MCP_TOKEN_MAX_TTL_SECONDS` (default 4 h / 14400; ceiling 366 days = 31622400, env `PLANTPAD_MCP_TOKEN_MAX_TTL_SECONDS`). Bodyless POST keeps the default. Non-integer values return `422`; out-of-range values return `400`. Returns the token once (`Cache-Control: no-store`) with `ttl_seconds` / `expires_at` reflecting the chosen lifetime; does not change `PLANTPAD_SESSION_TTL_SECONDS` |
| `GET` | `/api/auth/sessions` | the caller's active sessions (web and MCP) |
| `DELETE` | `/api/auth/sessions/{id}` | revoke one of the caller's own sessions (`404` for someone else's) |
| `POST` | `/api/auth/logout` | revokes the *current* session row, then clears both cookies |
| `GET` | `/api/auth/me` | the usual user object (unchanged) |
| `GET` | `/api/auth/config` | public auth switches, now including `session_ttl_seconds` |

Google, Microsoft, invite acceptance and password reset all mint sessions
through the same helper, so they get the same TTL, cookies and `kind='web'`
rows. A password reset revokes every existing session for that user; a password
change keeps the current session and revokes the rest.

## 3. CSRF

Cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` under `/api/` must send
`X-CSRF-Token` equal to the `plantpad_csrf` cookie. The comparison is
constant-time. Requests authenticated with `Authorization: Bearer` are exempt
(there is no ambient credential to abuse), and the pre-auth endpoints
(`login`, both password-reset calls, `accept-invite`, the OAuth callbacks) are
exempt so a user can sign in before a session exists.

The browser installs a fetch wrapper (`installCsrfFetch()` in `main.tsx`) that
adds the header to same-origin unsafe requests and lazily fetches
`/api/auth/csrf` when the cookie is missing — so no call site has to remember
it. Anything outside the SPA (curl, an MCP client, a script) that posts with a
cookie must send the header itself.

## 4. MCP integration contract

The MCP HTTP service does **not** need `PLANTPAD_JWT_SECRET`. It validates a
bearer token by introspecting the web app:

```
GET http://plantpad:3000/api/auth/session
Authorization: Bearer <token>
```

- `200` → `session.kind` is `mcp` (or `web`), `user.id` is the caller, and
  `session.expires_at` is the server-enforced deadline. Enforce
  `kind == "mcp"` so a browser cookie value cannot be replayed as an MCP token.
- `401` → missing, invalid, expired or revoked: answer `401` with
  `WWW-Authenticate: Bearer` and do not leak the reason.

The MCP server now introspects every `/mcp` request without caching, requires a
bearer session of kind `mcp`, caps its lifetime at `issued_at + max(PLANTPAD_MCP_SESSION_TTL_SECONDS, session.ttl_seconds)` (the introspected per-row lifetime, when larger, is honoured; `PLANTPAD_MCP_SESSION_TTL_SECONDS` remains the default/guard) and uses its user for tool calls. See [PlantPad MCP over HTTP](mcp-http-auth.md) for
the configuration, error responses and manual checks.

The token is minted by a signed-in user in **Settings → MCP access**, which
calls `POST /api/auth/session/mcp-token` (with the chosen lifetime from the
"Token lifetime" selector: 4 hours, 1 day, 7 days, 30 days, 90 days or 1 year)
and shows the token exactly once. When the chosen lifetime ends (or after the
user revokes it under `/api/auth/sessions`) the MCP endpoint starts answering
`401`.

## 5. Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PLANTPAD_JWT_SECRET` | unset | signs session tokens; auth is off without it |
| `PLANTPAD_SESSION_TTL_SECONDS` | `14400` | default/absolute lifetime for web sessions and bodyless MCP mints; fallback for legacy rows without `ttl_seconds` |
| `PLANTPAD_MCP_TOKEN_MAX_TTL_SECONDS` | `31622400` | ceiling for a per-mint MCP token lifetime (366 days) |
| `PLANTPAD_SESSION_COOKIE_SECURE` | unset | force/disable the `Secure` flag; unset derives it from `PLANTPAD_APP_URL` |
| `PLANTPAD_APP_URL` | `http://localhost:3000` | must be the public `https://` URL in production, or cookies lose `Secure` |

No new secret is required for MCP clients, and none of these values is exposed
to the browser: `/api/auth/config` publishes only the TTL and the OAuth
switches.

## 6. Deployment notes

- The `sessions` table gains `kind`, `revoked_at`, `last_seen_at`,
  `user_agent`, `ttl_seconds` on startup (`_ensure_columns`), so an existing
  `auth.db` is migrated in place. Nothing is dropped.
- Sessions issued before this change do not carry `jti`/`iat`/`kind`, so they
  are rejected and everyone signs in once after the deploy. That is intended:
  the old cookies had a 30-day lifetime.
- Because the cap is `created_at + row ttl_seconds` (COALESCE to
  `PLANTPAD_SESSION_TTL_SECONDS`), each session expires after the lifetime it
  was minted with (4 h by default for web sessions, or the chosen lifetime for
  an MCP token); changing the default TTL affects new mints and legacy rows
  without a stored value. Login pruning uses the same per-row TTL
  (`julianday(created_at) + COALESCE(ttl_seconds, ?) / 86400.0 <= julianday(now)`),
  so a year-long token is not deleted by a later login. There is no sliding
  renewal; re-login (or minting a new MCP token) is the refresh path.

## 7. Manual test checklist

Run against a container or `uvicorn app.main:app`. `$B` is the base URL,
`$C` is the cookie jar.

```bash
# 1. No credential -> 401 with a bearer challenge
curl -si $B/api/auth/session | sed -n '1p;/^WWW-Authenticate/Ip'
# expect: HTTP/1.1 401 Unauthorized, WWW-Authenticate: Bearer, {"detail":"Invalid session"}

# 2. Manual login sets a 4-hour HttpOnly cookie and returns the CSRF token
curl -si -c $C -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"…"}' $B/api/auth/login | grep -i set-cookie
# expect: plantpad_session … HttpOnly; Max-Age=14400; Path=/; SameSite=lax; Secure (on https)
#         plantpad_csrf … Max-Age=14400 (no HttpOnly)
# and the body contains session_ttl_seconds: 14400, no jwt_secret / password hash

# 3. Session validation succeeds
curl -s -b $C $B/api/auth/session
# expect: {"authenticated":true,…,"session":{"kind":"web","auth_via":"cookie","ttl_seconds":14400,…}}

# 4. CSRF is enforced for cookie writes
curl -s -o /dev/null -w '%{http_code}\n' -b $C -X POST $B/api/auth/session/mcp-token      # 403
CSRF=$(awk '$6=="plantpad_csrf" {print $7}' $C)
curl -s -b $C -H "X-CSRF-Token: $CSRF" -X POST $B/api/auth/session/mcp-token              # 200 + token
# the response is Cache-Control: no-store and shown once

# 5. The bearer token validates without cookies
curl -s -H "Authorization: Bearer <token>" $B/api/auth/session    # 200, kind "mcp", auth_via "bearer"

# 6. Logout invalidates server-side
curl -s -b $C -H "X-CSRF-Token: $CSRF" -X POST $B/api/auth/logout # {"ok":true,"revoked":true}
curl -s -o /dev/null -w '%{http_code}\n' -H "Cookie: plantpad_session=<old cookie>" $B/api/auth/session  # 401

# 7. Older than four hours is rejected
sqlite3 /data/auth.db \
  "UPDATE sessions SET created_at='2020-01-01T00:00:00+00:00' WHERE kind='web';"
curl -s -H "Cookie: plantpad_session=<cookie>" $B/api/auth/session   # 401 {"detail":"Session expired"}

# 8. Revocation by id
curl -s -b $C $B/api/auth/sessions                                  # list (current: true marks this one)
curl -s -X DELETE -b $C -H "X-CSRF-Token: $CSRF" $B/api/auth/sessions/<id>

# 9. Nothing secret in the browser
curl -s $B/api/auth/config   # only google_enabled, microsoft_enabled, auth_enabled, session_ttl_seconds
```

### MCP endpoint

Follow the [MCP HTTP curl checklist](mcp-http-auth.md#curl-checklist):

- Check public health and `401` without a valid MCP bearer.
- Initialize and list tools with a freshly minted token.
- Verify `401` after revoking the token and after backdating a disposable staging session.
- Run `--check` with the HTTP service configuration.

Automated coverage lives in `backend/tests/test_sessions.py` (cookie flags and
TTL, login body leak check, session introspection, bearer-only auth, CSRF
enforcement, logout replay, DB-expired and backdated rows, JWT-expired tokens,
kind mismatch, session listing/revocation, password change/reset revocation,
migration of an old `sessions` table) and `frontend/src/lib/csrf.test.ts`.
