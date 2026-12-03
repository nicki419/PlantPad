# Microsoft sign-in alerts

PlantPad attempts a Signal alert when the Microsoft sign-in start or callback
is blocked for one of the reasons below. Callback failures redirect with HTTP
302 to the app root with only the listed `auth_error` value.

| Alert reason | Trigger | User-facing result |
| --- | --- | --- |
| `microsoft_not_configured` | Missing Microsoft client ID or secret | Start: HTTP 503, “Microsoft sign-in is not configured”; callback: `microsoft_not_configured` (“Microsoft sign-in is not configured on this server.”) |
| `ms_token_exchange_failed` | Microsoft token exchange rejected or returned an unusable response | `microsoft_unavailable` (other exchange errors: `microsoft_sign_in_failed`, “Sign-in failed. Please try again.”) |
| `microsoft_unreachable` | Cannot reach the Microsoft token endpoint | `microsoft_unavailable` |
| `microsoft_invalid_state` | Missing or invalid callback code/state, browser cookie mismatch, expired or reused state | `invalid_state` (“Sign-in link expired. Please try again.”) |
| `microsoft_invalid_id_token` | ID token or Microsoft identity verification failed | `invalid_state` (“Sign-in link expired. Please try again.”) |
| `microsoft_internal_error` | Unexpected callback error | `microsoft_unavailable` |
| `microsoft_missing_session_secret` | Session signing secret missing | `microsoft_unavailable` |

`microsoft_unavailable` displays “Sign-in is temporarily unavailable. The team
has been notified.” This is not a delivery receipt. Microsoft sign-in fails
closed even if Signal is unreachable or unconfigured. Missing Signal settings
produce a `Signal alert configuration incomplete` error naming the missing fields.

The message is five lines (UTC time, to the second):

```text
PlantPad sign-in blocked
what: <detail>
reason: <reason code>
environment: <environment>
time: <YYYY-MM-DDTHH:MM:SSZ>
```

## Settings and delivery

Set these in the host deployment's `.env`:

| Variable | Value |
| --- | --- |
| `PLANTPAD_SIGNAL_API_URL` | Daemon or relay base URL, without `/api/v1/rpc` |
| `PLANTPAD_SIGNAL_ACCOUNT` | signal-cli sending account |
| `PLANTPAD_SIGNAL_RECIPIENTS` | Comma-separated recipient IDs |
| `PLANTPAD_SIGNAL_ALERT_WINDOW_SECONDS` | Per-reason dedupe window; default `300` seconds |
| `PLANTPAD_SIGNAL_TIMEOUT_SECONDS` | HTTP timeout; default `5` seconds |
| `PLANTPAD_ENVIRONMENT` | Message label; host Compose defaults to `production`, app default is `unknown` |

A process-local claim suppresses concurrent sends for the same reason. Success
keeps the reason suppressed until the window from the claim expires (five minutes
by default). Failure releases the claim; a later sign-in attempt can retry. No
automatic retries run, and restarting the process resets the de-duplication state.

## Host relay

The host signal-cli HTTP daemon binds `127.0.0.1:8081`. The host-network
`signal-relay` service forwards `172.24.0.1:8081` on the `cloudflare-net` bridge
to the daemon. Set `PLANTPAD_SIGNAL_API_URL=http://172.24.0.1:8081`. If you change
`SIGNAL_RELAY_BIND`, `SIGNAL_RELAY_PORT` or `SIGNAL_RELAY_TARGET_PORT` in the shell
or `.env`, keep the API URL in sync with the listener address and port. Apply with
`docker compose -f docker-compose.host.yml up -d --build`.

The relay is unauthenticated: anything on `cloudflare-net` can reach it and send
as the bot. Keep that bridge trusted; do not bind the relay to a public address
or expose it through the tunnel.

## Manual verification

Use a test deployment with Signal configured and the dedupe window clear:

```sh
BASE=http://127.0.0.1:13000
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/api/auth/microsoft/url"
curl -sS -D - -o /dev/null "$BASE/api/auth/microsoft/callback?code=x&state=y"
docker logs plantpad 2>&1 | grep -i 'Signal alert'
```

With Microsoft credentials configured, expect HTTP 200 from `/url`, then HTTP
302 to `<app root>/?auth_error=invalid_state` and a `microsoft_invalid_state`
Signal message. Without Microsoft credentials, expect 503 then 302 to
`<app root>/?auth_error=microsoft_not_configured`, with one alert for that reason.
At INFO log level, look for `Signal alert delivered` with the reason and RPC
timestamp if present. If INFO is filtered, verify receipt in Signal itself.
