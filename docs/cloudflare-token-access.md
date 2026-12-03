# Reading Microsoft/Entra ID tokens from our Cloudflare setup

Investigated 2026-12-03 against Cloudflare account `4f0a7cae18537501d5d1d1c0880e8fd6`
(zone `dreamsasi.de`, team domain `dreamsaside.cloudflareaccess.com`, tunnel
`DockFlare-Tunnel`).

## Verdict

**Token retrieval: NOT FEASIBLE.** No Microsoft/Entra ID access token, refresh token, or
equivalent credential exists anywhere in our Cloudflare setup that PlantPad (or anything
else) can read. Cloudflare Access authenticates the user against Entra ID and then throws
the IdP token away; the only thing it forwards to the origin is a Cloudflare-signed
identity assertion that carries an email and a subject, not a token.

There is also nowhere to *store* one: the account has zero Workers, so there are no
Workers Secrets, no KV binding, no Durable Object and no Secrets Store consumer. Even if
there were, Worker secrets and Secrets Store values are write-only by design.

**Microsoft sign-in itself: FEASIBLE, two ways** (both detailed below):

| Route | What you get | Effort | Needs a Microsoft app registration? |
| --- | --- | --- | --- |
| **A — trust the Access assertion** (recommended) | Verified email + stable subject for the user. No Microsoft token. | ~40 lines in `backend/app/auth.py` + one Access app change | No — reuses Cloudflare's existing Entra app |
| **B — own OAuth code flow in PlantPad** | Real `access_token` + `refresh_token` from Microsoft | A new flow mirroring the Google one | Yes — new Entra app registration + client secret |

If the goal is "sign in with Microsoft, no password", Route A. If something in the app must
call Microsoft Graph on the user's behalf, Route B — and the token then comes **from
Microsoft's token endpoint at login time**, not from Cloudflare.

## What was checked, and what it returned

All checks used the DockFlare API token, which holds tunnel/DNS/Access scope only. Every
result below is a live API response, not a guess.

| Surface | Result |
| --- | --- |
| **Workers scripts** (`GET /accounts/{id}/workers/scripts`) | `200`, `result: []` — **zero Workers in the account** |
| **Workers Secrets** | Nothing to attach a secret to. Cloudflare documents secret values as invisible after creation ("secret values are not visible within Wrangler or Cloudflare dashboard after you define them"), so the API can list names but never return a value. |
| **Secrets Store** (`/accounts/{id}/secrets_store/stores`) | `Authentication error` — token lacks the scope. Even with it, the API returns stores and secret *metadata* (`Get a secret by ID` carries name/scopes, not the value); the value is only readable through a binding inside a Worker, and no Worker exists to hold one. |
| **Workers KV** (`/accounts/{id}/storage/kv/namespaces`) | `Authentication error` — token lacks `Workers KV Storage: Read`, so namespaces cannot be enumerated from here. KV values *are* readable (API or `env.KV.get(key)`), but only a Worker can bind one, and there are none. |
| **Durable Object storage** | Readable only from inside the Durable Object. No Workers ⇒ no Durable Objects. |
| **R2** (`/accounts/{id}/r2/buckets`) | `Authentication error` — token lacks R2 scope. Bucket objects are only readable with R2/S3 credentials, which the PlantPad container does not have. |
| **Cloudflare API tokens** | Token secrets are shown once at creation and never again. The one token we hold (DockFlare's) is a tunnel/DNS/Access management credential, not a Microsoft credential, and it is not available to PlantPad. |
| **Access identity providers** | Two configured: Google (`a8901712-…`) and **Microsoft Entra ID** (`bf86a3f3-0a46-409f-bb85-04714e8142ca`, `type: azureAD`, client id `50943bfe-d75e-4b4d-8364-eea696940bf3`, `directory_id: common`, callback `https://dreamsaside.cloudflareaccess.com/cdn-cgi/access/callback`). The Entra app registration is Cloudflare's, its secret lives in Cloudflare (write-only), and no app currently allows this IdP. |
| **Tunnel ingress** | `plantpad.dreamsasi.de → http://plantpad:3000` directly. No Worker sits between the edge and the container, so there is no place a token could be injected even in principle. |
| **Live request** | `curl -sI https://plantpad.dreamsasi.de/` → `302` to `dreamsaside.cloudflareaccess.com/cdn-cgi/access/login/plantpad.dreamsasi.de?kid=55d54352d1ef8e6d73106746ac7f8d7a6f310b4973b3b1d1d925e349535a7255…`. The `kid` is the Access app's AUD tag (see Route A). |
| **Access app for PlantPad** | `DockFlare-plantpad.dreamsasi.de`, aud `55d54352d1ef8e6d73106746ac7f8d7a6f310b4973b3b1d1d925e349535a7255`, `allowed_idps: [Google only]`, policy = allow `niklas.braun30419@gmail.com`, session 4 h. |
| **PlantPad container env** | Google + SMTP + JWT vars only. **No** Cloudflare or Microsoft credentials of any kind. |

## Why the token is not there

The Access application token (`Cf-Access-Jwt-Assertion` header, `CF_Authorization` cookie)
has exactly these claims:

```
aud, email, exp, iat, nbf, iss, type ("app"), identity_nonce, sub, country
```

Cloudflare's own documentation for that token lists the same field set — there is no
`access_token`, `refresh_token`, or IdP credential in it or in any other header Cloudflare
sends to the origin. The `identity_nonce` claim is only a cache key for
`…/cdn-cgi/access/get-identity`, which likewise returns identity attributes (email, IdP id,
groups), never tokens. Cloudflare keeps the Entra token on its side of the connection
because it is the OAuth client; the origin is not part of that flow.

So the chain "user signs in with Microsoft at the edge → our app reads their Microsoft
token" simply does not exist. The two legs have to be joined inside PlantPad, either by
accepting the edge's identity claim (Route A) or by running our own flow (Route B).

## Route A — accept the Access assertion (recommended)

Turn on Microsoft as an allowed IdP for the PlantPad Access app; the browser already
carries a Cloudflare-signed assertion to the origin; PlantPad verifies it and mints its own
session from the email. No Microsoft token involved, no new app registration, no secret to
manage.

Config (container env, follows the existing `PLANTPAD_` prefix in `backend/app/config.py`):

```
PLANTPAD_ACCESS_TEAM_DOMAIN=https://dreamsaside.cloudflareaccess.com
PLANTPAD_ACCESS_AUD=55d54352d1ef8e6d73106746ac7f8d7a6f310b4973b3b1d1d925e349535a7255
```

The retrieval call, in `backend/app/auth.py` (python-jose and httpx are already
dependencies):

```python
from jose import JWTError, jwt

ACCESS_CERTS = f'{settings.access_team_domain}/cdn-cgi/access/certs'

async def _access_claims(request: Request) -> dict | None:
    token = request.headers.get('Cf-Access-Jwt-Assertion')
    if not token:
        return None
    async with httpx.AsyncClient(timeout=10.0) as client:
        jwks = (await client.get(ACCESS_CERTS)).json()
    try:
        return jwt.decode(
            token, jwks, algorithms=['RS256'],
            audience=settings.access_aud,
            issuer=settings.access_team_domain,
            options={'require': ['exp', 'iss', 'aud']},
        )
    except JWTError:
        return None
```

Then a `GET /api/auth/access` route sets `plantpad_session` from `claims['email']`
(create-or-link the user, exactly like the Google callback does at
`backend/app/auth.py:307-345`), and the login page's "Sign in with Microsoft" button simply
navigates there. `sub` is the stable per-user id and should be stored next to `google_id`
(e.g. `entra_id`) so a later email change does not orphan the account.

Operator steps:
1. Zero Trust → Access → Applications → `DockFlare-plantpad.dreamsasi.de` → Authentication
   → add **Microsoft Entra ID** to the allowed identity providers (today: Google only).
   API equivalent: `PUT /accounts/{id}/access/apps/{app_id}` with `allowed_idps` containing
   both `a8901712-0603-4a49-8f7f-fc142649e7e8` and `bf86a3f3-0a46-409f-bb85-04714e8142ca`.
2. Keep the allow policy email-scoped. The Entra IdP is `directory_id: common` (personal
   Microsoft accounts included), so identity-provider choice alone is not an authorization
   decision — the email/groups policy is.
3. Set the two env vars above on the `plantpad` container and restart it.

Caveats: this only works for traffic that actually passed through the tunnel + Access. If
PlantPad is ever reachable another way (LAN `:3000`), there is no assertion and the route
must fall back to the existing password/Google login — never to a header or query value.

## Route B — PlantPad's own Microsoft OAuth flow

Mirror the Google flow (`/api/auth/google/url`, `/api/auth/google/callback`) against the v2
endpoint. This is the only route that yields an actual Microsoft token, and it is the
call that retrieves it:

```python
token_resp = await client.post(
    f'https://login.microsoftonline.com/{settings.microsoft_tenant}/oauth2/v2.0/token',
    data={
        'client_id': settings.microsoft_client_id,
        'client_secret': settings.microsoft_client_secret,
        'code': code,
        'grant_type': 'authorization_code',
        'redirect_uri': f'{settings.app_url.rstrip("/")}/api/auth/microsoft/callback',
        'scope': 'openid profile email offline_access',
    },
)
tokens = token_resp.json()   # access_token, refresh_token, id_token
```

Authorize URL: `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize` with
`response_type=code`, `code_challenge`/`code_challenge_method=S256` (PKCE),
`scope=openid profile email offline_access`, and the same `state` token trick the Google
flow uses (`_make_state_token` / `_verify_state_token`).

New config (`PLANTPAD_MICROSOFT_CLIENT_ID`, `PLANTPAD_MICROSOFT_CLIENT_SECRET`,
`PLANTPAD_MICROSOFT_TENANT`), plus `PLANTPAD_MICROSOFT_CLIENT_SECRET` in `.env` handled the
same way as the Google secret — operator-supplied, never printed, never committed.

Operator steps:
1. Entra admin centre → App registrations → New registration, name `PlantPad`.
   Supported account types: "Accounts in any organizational directory and personal Microsoft
   accounts" (matches Cloudflare's `common`), or single-tenant if only SDU/your tenant
   should sign in — pick one and put it in `PLANTPAD_MICROSOFT_TENANT`.
2. Authentication → Add platform → Web → redirect URI
   `https://plantpad.dreamsasi.de/api/auth/microsoft/callback` (exact string, trailing
   slash matters — same failure mode as the Google `redirect_uri_mismatch`).
3. Certificates & secrets → New client secret; hand it over out-of-band (Proton Pass link,
   as with Google), not in chat.
4. Optional, only if Graph data is needed: API permissions → Microsoft Graph →
   `User.Read` (delegated) + admin consent.

The Cloudflare Entra app (`50943bfe-…`) cannot be reused for this — its secret is
write-only inside Cloudflare and its redirect URI is pinned to the Access callback.

## Security constraints (both routes)

- **Never log** the assertion, `CF_Authorization` cookie, access token, refresh token, or
  authorization code — a token in a log line is a leaked credential. Log the user email or
  the `sub`, nothing else.
- **Never expose** a Microsoft token to the browser. No token in JSON responses, no token in
  a cookie, no token in a redirect URL. Route A has no token to expose; Route B keeps tokens
  server-side only.
- **Do not trust bare headers.** `Cf-Access-Authenticated-User-Email` and any
  `X-Forwarded-*` value are client-forgeable if the origin is reachable off-tunnel. Only the
  RS256-verified `Cf-Access-Jwt-Assertion` (signature + `iss` + `aud` + `exp`) is trustworthy.
- **Do not store tokens in Cloudflare KV/R2** as a workaround. Anything the Worker can read
  from KV is readable by any principal holding `Workers KV Storage: Read`, and a long-lived
  refresh token in KV is worse than a client secret in `.env`.
- **Fail closed.** If verification or the token exchange fails, deny the sign-in with a
  generic message; never fall through to an unauthenticated or default-user path.
- If Route B stores a refresh token for Graph access, encrypt it at rest (the DB is a plain
  SQLite file) and give it a rotation/revocation path.

## Consequences for the dependent cards

- **t_07b842d3 (wire Cloudflare token retrieval into Microsoft login)** — there is nothing
  to wire. Under Route A the "retrieval" is `request.headers['Cf-Access-Jwt-Assertion']`;
  under Route B it is the `POST …/oauth2/v2.0/token` call above. The card's premise
  (a token sitting in Cloudflare) is false.
- **t_c0202ba3 (block + Signal when token unavailable)** — the failure it should alert on is
  a failed OAuth exchange / missing config, not an unreachable Cloudflare secret. The
  graceful-degradation logic is still worth having, but it belongs on the Microsoft flow.
- **t_84301f29 (implement Microsoft OAuth)** — unaffected and still the core of the work;
  Route B is essentially this card, Route A is a much smaller alternative.
- The root card's own instruction ("if you cannot read it from Cloudflare, block and send a
  message on Signal") is now the triggered branch: token retrieval is not possible.
