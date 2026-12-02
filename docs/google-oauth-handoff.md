# PlantPad Google sign-in — operator handoff

One-time setup, roughly 10 minutes: create an OAuth client in Google Cloud, then put its
two values in a file on the PlantPad host. Nothing about PlantPad changes until you reply;
the enablement run happens after that.

Use a browser signed in as the Google account that should own PlantPad's admin login —
**your personal gmail, `niklas.braun30419@gmail.com`**, not the SDU/university account. (A
project that lives inside a Workspace organization only offers the "Internal" user type,
which locks sign-in to that organization.) If the account should be different, use the
different one everywhere below and say so in your reply — the address is also written into
the PlantPad admin row, so the two must agree.

The client secret is shown in full only once. It goes into the file in Part 2 — never into
chat, a ticket comment, or a commit.

## Part 1 — Google Cloud console

### Step 1 — the project

Open https://console.cloud.google.com/, then use the project selector in the top bar →
**New project** → name `PlantPad` → **Create**. Confirm the selector now shows `PlantPad`
before going on.

### Step 2 — OAuth consent screen

**APIs & Services → OAuth consent screen**

- User type **External** → **Create**
- App name `PlantPad`; *User support email* and *Developer contact information* = your
  gmail → **Save and continue**
- Scopes: keep the defaults (`openid`, `email`, `profile`) → **Save and continue**
- Test users: **Add users** → your gmail → **Save**
- Leave *Publishing status* on **Testing**. PlantPad asks only for those non-sensitive
  scopes, so no verification review is needed; while Testing, only accounts listed as test
  users can sign in.
- No API needs to be enabled — sign-in uses Google's OpenID Connect userinfo endpoint,
  which requires no API enablement.

### Step 3 — the OAuth client

**APIs & Services → Credentials → Create credentials → OAuth client ID**

- Application type: **Web application**
- Name: `PlantPad web`
- *Authorized JavaScript origins*: leave empty
- *Authorized redirect URIs*: **Add URI**, and paste exactly this string:

```
https://plantpad.dreamsasi.de/api/auth/google/callback
```

**Exact-match critical.** PlantPad sends this value to Google on every sign-in, so it must
agree character for character: `https` (not `http`), no `www.`, no port, and **no trailing
slash**. A near miss is the most common cause of `Error 400: redirect_uri_mismatch`. A
trailing slash is worse than an error: PlantPad's catch-all page answers 200, so the
browser silently lands back on the login screen with no message at all.

### Step 4 — copy the credentials

**Create**. The dialog shows *Client ID* and *Client secret* — copy both, or use *Download
JSON*. (You can reopen the client later and reset the secret, but resetting invalidates
whatever is already deployed.)

## Part 2 — the secrets file on the host

The enablement script runs as the `hermes` user and reads exactly
`/home/hermes/.hermes/secrets/plantpad_google.env`. A copy under `/home/nick/...` is
unreadable to it (`/home/nick` is mode 750), so this path and owner are not optional.

### Step 1 — write the file

Paste this single line into a shell on the PlantPad host (`sudo` asks for your password
first). It creates the directory (mode 700) and the file (mode 600, owner `hermes`),
prompts twice without echoing, and writes the two lines:

```bash
sudo bash -c 'set -e; umask 077; d=/home/hermes/.hermes/secrets; f=$d/plantpad_google.env; install -d -m 700 -o hermes -g hermes "$d"; printf "Client ID: "; IFS= read -r -s cid; printf "\nClient secret: "; IFS= read -r -s csec; printf "\n"; { [ -n "$cid" ] && [ -n "$csec" ]; } || { echo "empty value - nothing written"; exit 1; }; printf "PLANTPAD_GOOGLE_CLIENT_ID=%s\nPLANTPAD_GOOGLE_CLIENT_SECRET=%s\n" "$cid" "$csec" > "$f"; chown hermes:hermes "$f"; chmod 600 "$f"; unset cid csec; echo "OK: $f written (hermes:hermes, 600)"'
```

At `Client ID:` paste the client id (it ends in `.apps.googleusercontent.com`); at
`Client secret:` paste the `GOCSPX-…` value. No quotes, no spaces around `=`, no `export`
— the snippet writes those lines for you, and your shell history only ever holds the
command above, never the values. If it prints `empty value - nothing written`, one prompt
came back blank: run it again.

### Step 2 — verify it without printing the values

Then check what landed. This prints mode, owner and the *length* of each value, never the
values themselves:

```bash
sudo stat -c '%a %U:%G %n' /home/hermes/.hermes/secrets /home/hermes/.hermes/secrets/plantpad_google.env && sudo awk -F= '/^PLANTPAD_GOOGLE_CLIENT_(ID|SECRET)=/{printf "%s length=%d\n", $1, length($2)}' /home/hermes/.hermes/secrets/plantpad_google.env
```

Expected (client id is typically 70–80 characters, the secret 35; a length of `0` or a
missing line means that value did not get written):

```text
700 hermes:hermes /home/hermes/.hermes/secrets
600 hermes:hermes /home/hermes/.hermes/secrets/plantpad_google.env
PLANTPAD_GOOGLE_CLIENT_ID length=72
PLANTPAD_GOOGLE_CLIENT_SECRET length=35
```

## Reply with

Two lines, no secrets:

```text
gmail: <the address you signed in with and added as a test user>
handoff: file in place, <the four permission/length lines from the check above>
```

## What happens next

Hermes runs, on the host as `hermes`:

```bash
cd /home/hermes/projects/PlantPad && scripts/enable-google-login.sh --account <the gmail from your reply> --apply
```

That script validates the handoff file, rewrites PlantPad's `.env` (client id, secret, and
`PLANTPAD_APP_URL`), recreates the `plantpad` container (a few seconds of downtime, no
rebuild), and renames the bootstrap admin row to your gmail. It then probes the live
deployment and reports back on the board card with:

- the client id prefix and lengths (never the secret),
- the redirect URI it used, which must be the same string you registered,
- `admin user 1 now uses <your gmail>`,
- `GET /api/auth/config` → `{"google_enabled":true,"auth_enabled":true}`,
- `GET /api/auth/google/url` → an `accounts.google.com` consent URL carrying the real
  client id (a real id, not a placeholder),
- container logs after the restart with no OAuth or startup errors.

Then it tells you to open https://plantpad.dreamsasi.de, sign in with Google, and confirm
you land inside PlantPad as admin. Two things about that first sign-in are normal:

- PlantPad sits behind Cloudflare Access, so the callback can bounce you through the
  Access login first and return you to it. Finish the Google consent within about ten
  minutes; a long detour there can expire the one-time code and drop you on the login page
  with `auth_error=invalid_state`.
- If you get `redirect_uri_mismatch`, the registered URI does not match the string in
  Part 1 exactly — re-open the client and fix it. If you get `auth_error=not_invited`, the
  gmail in your reply differs from the Google account you signed in with.

If any precondition fails, the run stops and reports exactly which one instead of writing
anything. No secret is ever printed, committed, or pasted into a card.
