# PlantPad Microsoft sign-in — operator handoff

Create a separate Entra app for PlantPad and hand off its client secret out of band.
Do not reuse the Cloudflare Access app (`50943bfe-…`): its secret is not retrievable
from Access, and its redirect URI is for the Access callback, not PlantPad.

## Part 1 — Microsoft Entra admin center

1. Open the **Microsoft Entra admin center → Entra ID → App registrations → New registration**.
   Name it `PlantPad`. Pick **Supported account types** to match the endpoint you will configure:

   | Supported account types | `PLANTPAD_MICROSOFT_TENANT` |
   | --- | --- |
   | Accounts in this organizational directory only | Directory (tenant) ID (a GUID) |
   | Accounts in any organizational directory | `organizations` (work or school) |
   | Accounts in any organizational directory and personal Microsoft accounts | `common` (work, school, or personal) |
   | Personal Microsoft accounts only | `consumers` |

   Prefer a single trusted tenant, or set `PLANTPAD_MICROSOFT_ALLOWED_TENANTS` to a CSV of
   trusted tenant IDs. The initial account match uses mutable Microsoft email/username
   claims, not proof of mailbox ownership. Microsoft specifically warns against using these
   claims for authorization (see the ID token claims reference below). Do not enable unrestricted
   multi-tenant account linking without an independent verification or linking mechanism.
2. In **Authentication**, add a **Web** platform (not SPA). Paste this exact redirect URI,
   with no trailing slash:

   ```text
   https://plantpad.dreamsasi.de/api/auth/microsoft/callback
   ```

3. On **Overview**, copy the **Application (client) ID**. In **Certificates & secrets → Client secrets → New client secret**,
   create a secret and copy its **Value**, not the Secret ID. Save its expiry date for rotation.
   The value is only displayed once. Send it through the agreed secret-sharing channel, never
   in chat, a ticket, a shell command, or a commit.

## Part 2 — host handoff and enablement

As the host's `hermes` user, use a private editor or the approved secret handoff to put
these raw values in `~/.hermes/secrets/plantpad_microsoft.env` (mode `600`):

```dotenv
PLANTPAD_MICROSOFT_CLIENT_ID=<application-client-id>
PLANTPAD_MICROSOFT_CLIENT_SECRET=<client-secret-value>
PLANTPAD_MICROSOFT_TENANT=<tenant-guid-or-alias>
```

Ensure the host deployment has an image built from the revision containing Microsoft sign-in.
If needed, build it first with `docker compose -f docker-compose.host.yml build plantpad`.
In the host checkout set the optional `PLANTPAD_MICROSOFT_ALLOWED_TENANTS` in `.env`. Use a
strong existing `PLANTPAD_JWT_SECRET`. The script sets `PLANTPAD_APP_URL` to
`https://plantpad.dreamsasi.de` so the registered callback matches.

```bash
scripts/enable-microsoft-login.sh
scripts/enable-microsoft-login.sh --apply
```

The first command validates the handoff without changing anything. `--apply` updates `.env`,
recreates only the host PlantPad service, and prints `GET /api/auth/config`; check that
`microsoft_enabled` is `true`. Sign in through Cloudflare Access first. At PlantPad's login
page, click **Sign in with Microsoft** and confirm an existing or invited account lands in
the app. Test a non-invited account too. Ensure any proxy or request log excludes the
Microsoft callback's query string; it contains the one-time authorization code.

Access, refresh, and ID tokens are encrypted at rest and never sent to the browser. The
browser receives only the ordinary PlantPad session cookie on success. Logout removes
stored Microsoft tokens. Rotating `PLANTPAD_JWT_SECRET` makes previously stored OAuth tokens
unreadable; sign in again to replace them. To turn off Microsoft login, remove either Microsoft
credential from `.env` and recreate PlantPad; confirm `microsoft_enabled` is `false`.

## Callback errors

| `auth_error` | What to check |
| --- | --- |
| `microsoft_cancelled` | User denied or abandoned sign-in; start again. |
| `microsoft_not_configured` | Configure both credentials and recreate the service. `/api/auth/microsoft/url` returns 503 when disabled. |
| `microsoft_sign_in_failed` | Start again; check the Entra app, callback URI, and server logs if it persists. |
| `invalid_state` | Missing, expired, reused, or browser-mismatched state, or an invalid ID token. Restart in the same browser. |
| `microsoft_token_exchange_failed` | Check the secret value and expiry, redirect URI, and tenant. Restart instead of reusing a code. |
| `microsoft_unreachable` | Check the server's outbound connectivity to Microsoft. |
| `tenant_mismatch` | Check the account's directory and the tenant allowlist. |
| `microsoft_no_email` | Microsoft did not supply a usable email address. |
| `not_invited` | Ask a PlantPad admin to invite the address returned by Microsoft. |

Microsoft references: [Register an app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app), [redirect URI setup](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri), [client secrets](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials), and [ID token claims](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference).
