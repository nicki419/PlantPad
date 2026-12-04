# Keeping the fork in sync with upstream

`nicki419/PlantPad` is a fork of `Tokushiro/PlantPad`. Upstream commits arrive as
large "sync from server" snapshots (see `2c5e6b1` / `db7a44c`) rather than
incremental PRs, so the merge is usually mechanical but touches many files at once.

## Remotes

```bash
git remote -v
# origin   https://github.com/nicki419/PlantPad.git
# upstream https://github.com/Tokushiro/PlantPad.git
```

Both are HTTPS and authenticate through the `gh` CLI credential helper. The host
has no SSH key for GitHub — do not switch the remotes to `git@github.com:`.

## Routine sync

```bash
cd ~/projects/PlantPad
git fetch upstream --prune
git log --oneline main..upstream/main     # what is new upstream
git log --oneline upstream/main..main     # what is ours (must stay)
git merge upstream/main                   # or: git rebase upstream/main
```

- Default to **merge**, not rebase: our `main` is published on the fork and other
  worktrees branch from it, so rewriting it forces a force-push and orphans the
  kanban worktrees.
- Resolve in favour of upstream for anything we have not intentionally changed;
  our deliberate divergence is small and lives in known files (see below).
- After the merge: rebuild and re-verify, do not trust the merge alone.

```bash
sg docker -c "docker compose -f docker-compose.host.yml build"
sg docker -c "docker compose -f docker-compose.host.yml up -d"
curl -s http://127.0.0.1:13000/api/health
curl -s http://127.0.0.1:13000/api/auth/config
```

## Files we own (expect conflicts here)

| File | Why it differs |
|---|---|
| `docker-compose.host.yml` | host deployment: `env_file`, `/data` volume, `127.0.0.1:13000`, DockFlare labels for `plantpad.dreamsasi.de` |
| `Dockerfile` | installs two pinned, digest-verified PlantUML jars (`plantuml-pdf-1.2026.3.jar` as the legacy default plus `plantuml-1.2026.10.jar`) into `/opt/plantuml/jars`, keeps `/opt/plantuml/plantuml.jar` as a symlink to the `-pdf` build, and ships the GPL text; only the `-pdf` artifact bundles Batik, which PlantUML's `<latex>` tag needs (see `docs/repro/latex-edge-labels/README.md` and `docs/third-party-plantuml.md`). Keep this on merge, and send it upstream |
| `scripts/enable-google-login.sh` | OAuth handoff (secret never passes through chat) |
| `frontend/package.json` + lock | upstream declares `@codemirror/autocomplete` nowhere and pins everything to `latest`; the lock drifts so `npm ci` refuses to run |
| `.env` (untracked) | host secrets, mode 600 — never commit |
| `docs/`, `.hermes/` | fork-only notes |

### Deliberate functional divergence

This fork removes upstream's AI assistant panel and the provider plumbing behind
it: the backend module and its `/api/planty*` routes, the per-user admin toggle
and `planty_enabled` column, the admin BYOK settings endpoints, the frontend
panel plus its header toggle and settings placement option, and the AI provider
keys in `config.py`. Existing databases keep an unread `users.planty_enabled`
column — SQLite has no drop-capable migration runner here, so leave it. A merge
from `upstream/main` will bring all of that back, so re-apply the removal instead
of resolving those files in upstream's favour. Keep `httpx` (Google OAuth in
`auth.py` uses it) and keep the Style Studio components, which are unrelated to
the assistant.

Upstream's own `docker-compose.yml` targets Tokushiro's server
(`plantuml.tokushiro.com`, `cloudflare-net`, `approved-google-users` group). Never
run it on this host; use `docker-compose.host.yml`.

## Sending fixes back

Fixes that are not host-specific (the admin-bootstrap bug, the missing frontend
dependency, the stale test suite) belong upstream: branch off `upstream/main`,
commit, and open a PR against `Tokushiro/PlantPad` with `gh pr create --repo
Tokushiro/PlantPad --head nicki419:<branch>`.

## Verified state (2026-11-30)

- `git rev-list --count upstream/main..main` = 2 (the frontend dependency fix and
  the Google sign-in script), `main..upstream/main` = 0.
- merge-base `9c619a5` = upstream/main at that time.
