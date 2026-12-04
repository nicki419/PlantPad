# Environments (host deployment on dreamsasi.de)

PlantPad runs on the dreamsasi host as **live + two staging environments**. They
share nothing but the Docker image recipe: each has its own container, its own
data directory (SQLite auth/projects + diagram files), its own port and its own
JWT secret, so a staging deploy can never touch live data or sessions.

| Environment | URL | LAN | Container | Image | Data |
|---|---|---|---|---|---|
| live | https://plantpad.dreamsasi.de | `127.0.0.1:13000` | `plantpad` | `plantpad:local` | `./data` |
| staging 1 | https://s1.dreamsasi.de | `127.0.0.1:13010` | `plantpad-staging-1` | `plantpad:staging` | `./data-staging-1` |
| staging 2 | https://s2.dreamsasi.de | `127.0.0.1:13011` | `plantpad-staging-2` | `plantpad:staging` | `./data-staging-2` |

Compose files: `docker-compose.host.yml` (live, from the repository root) and
`docker-compose.staging.yml` (both staging environments).

## Deploying to staging

```bash
docker compose -f docker-compose.staging.yml build   # tags plantpad:staging, never plantpad:local
docker compose -f docker-compose.staging.yml up -d
```

The staging build uses a separate image tag, so testing a branch cannot change
the image live runs. Promote by rebuilding live explicitly:

```bash
docker compose -f docker-compose.host.yml up -d --build
```

Staging containers keep the same compose *project* name as live (`plantpad`,
taken from the directory), so never run `docker compose ... down --remove-orphans`
from either file: it would remove the other file's containers. `down` without that
flag only removes the services declared in the file it is given.

## Configuration

Each staging environment has its own `.env.staging-1` / `.env.staging-2` (mode 600,
git-ignored). They are copies of `.env` with:

- `PLANTPAD_APP_URL` pointed at the staging hostname — reset links and any
  absolute URLs must not send people back to live;
- a distinct `PLANTPAD_JWT_SECRET`, so a staging cookie is worthless on live.

SMTP and the admin address are shared with live: the admin account is seeded
password-less on first boot, and sign-in works through "forgot password" (or
Google once OAuth credentials are set). Nothing is seeded from live data —
staging starts empty on purpose.

### PlantUML jars

The image ships two digest-pinned PlantUML releases in `/opt/plantuml/jars`
(`plantuml-pdf-1.2026.3.jar`, the default and only build with Batik for
`<latex>`, plus `plantuml-1.2026.10.jar`) and keeps
`/opt/plantuml/plantuml.jar` as a symlink to the `-pdf` build. Compose sets both
`PLANTPAD_PLANTUML_JAR_PATH` (last-resort fallback) and
`PLANTPAD_PLANTUML_JAR_DIR` (the only directory the registry may execute jars
from). To add a release without rebuilding, copy a
`plantuml[-pdf]-<version>.jar` into that directory inside the container and
register it under `/admin → PlantUML versions`; the global default is stored in
the database, so a redeploy never changes an admin's choice. See
`docs/plantuml-jar-versions.md`.

## Exposure (DockFlare)

Each compose service carries `dockflare.*` labels; DockFlare reconciles the
Cloudflare tunnel, DNS record and Access app on its own:

```yaml
labels:
  - "dockflare.enable=true"
  - "dockflare.hostname=s1.dreamsasi.de"
  - "dockflare.service=http://plantpad-staging-1:3000"
  - "dockflare.access.group=personal"
```

All three environments use the `personal` Access group (IdP-bound, 4 h session,
allow-list: the owner's e-mail). There is no public path on staging.

Hostnames are **single-label** (`s1.dreamsasi.de`, not `s1.plantpad.dreamsasi.de`)
because Cloudflare's Universal SSL certificate only covers `dreamsasi.de` and
`*.dreamsasi.de` — a two-level name has no edge certificate and fails the TLS
handshake. Serving `s1.plantpad.dreamsasi.de` would need Total TLS / Advanced
Certificate Manager (a paid zone add-on); with that in place, changing the label
and `PLANTPAD_APP_URL` is the whole migration.

## Verifying an environment

```bash
# 1. rule active
dockflare rules | grep s1.dreamsasi.de
# 2. DNS at the edge
dig +short s1.dreamsasi.de @1.1.1.1
# 3. TLS + tunnel + Access (and origin health on the LAN port)
curl -sI https://s1.dreamsasi.de/ | head -1     # 302 -> *.cloudflareaccess.com
curl -s http://127.0.0.1:13010/api/health       # {"ok":"true",...}
```

A `302` to `cloudflareaccess.com` is the expected answer for a protected host;
`200` would mean the host is bypassing Access.
