#!/usr/bin/env bash
# Enable Microsoft sign-in on the host from a private handoff file.
# Usage: scripts/enable-microsoft-login.sh [--apply]
set -euo pipefail

HANDOFF="${HOME}/.hermes/secrets/plantpad_microsoft.env"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
APPLY=0
case "${1:-}" in
  '') ;;
  --apply) APPLY=1 ;;
  *) printf 'Usage: %s [--apply]\n' "$0" >&2; exit 2 ;;
esac
if [ "$#" -gt 1 ]; then
  printf 'Usage: %s [--apply]\n' "$0" >&2
  exit 2
fi

# Python reads the secret directly from disk, never from argv or the environment.
python3 - "$HANDOFF" "$REPO/.env" "$APPLY" <<'PY'
import os
import pathlib
import re
import stat
import sys
import tempfile

handoff, env_file = map(pathlib.Path, sys.argv[1:3])
apply = sys.argv[3] == '1'
app_url = 'https://plantpad.dreamsasi.de'
client_id, client_secret, tenant = (
    'PLANTPAD_MICROSOFT_CLIENT_ID', 'PLANTPAD_MICROSOFT_CLIENT_SECRET', 'PLANTPAD_MICROSOFT_TENANT',
)
keys = {client_id, client_secret, tenant}
guid = r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
try:
    if stat.S_IMODE(handoff.stat().st_mode) & 0o077:
        sys.exit(f'Fix permissions on {handoff}: expected owner-only access (chmod 600).')
    lines = handoff.read_text().splitlines()
except (OSError, UnicodeError):
    sys.exit(f'Cannot read {handoff}; create it with all three Microsoft settings.')
values = {}
for line in lines:
    name, separator, value = line.partition('=')
    if separator and name in keys:
        if name in values:
            sys.exit(f'Duplicate {name} in the handoff file.')
        values[name] = value.strip()
for name in keys:
    if not values.get(name):
        sys.exit(f'Missing {name} in the handoff file.')
if not re.fullmatch(guid, values[client_id], re.IGNORECASE):
    sys.exit(f'{client_id} must be a GUID.')
if not (values[tenant] in {'common', 'organizations', 'consumers'}
        or re.fullmatch(guid, values[tenant], re.IGNORECASE)):
    sys.exit(f'{tenant} must be common, organizations, consumers, or a GUID.')
if any(char in values[client_secret] for char in ("'", '\\', '\0')):
    sys.exit(f'{client_secret} contains unsupported dotenv characters; use the raw secret value.')
print(f'client id : set ({len(values[client_id])} chars)')
print(f'secret    : set ({len(values[client_secret])} chars)')
print(f'tenant    : {values[tenant]}')
print(f'redirect  : {app_url}/api/auth/microsoft/callback')
if not apply:
    print('Dry run — re-run with --apply to write .env and recreate the container.')
    sys.exit(0)

values[client_secret] = "'" + values[client_secret] + "'"
values['PLANTPAD_APP_URL'] = app_url
text = env_file.read_text()
for name, value in values.items():
    # Remove duplicate assignments; preserve all other settings.
    assignment = re.compile(rf'^[ \t]*(?:export[ \t]+)?{name}[ \t]*=.*$', re.M)
    text = assignment.sub('', text).rstrip('\n') + f'\n{name}={value}\n'
with tempfile.NamedTemporaryFile(mode='w', dir=env_file.parent, prefix='.env.microsoft.', delete=False) as out:
    try:
        out.write(text)
        out.close()
        os.replace(out.name, env_file)
    finally:
        pathlib.Path(out.name).unlink(missing_ok=True)
print('Updated .env with Microsoft settings and PLANTPAD_APP_URL.')
PY

if [ "$APPLY" -eq 1 ]; then
  cd "$REPO"
  if docker info >/dev/null 2>&1; then
    docker compose -f docker-compose.host.yml up -d --force-recreate plantpad
  else
    sg docker -c 'docker compose -f docker-compose.host.yml up -d --force-recreate plantpad'
  fi
  echo 'auth config:'
  curl -fsS --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:13000/api/auth/config
  printf '\n'
fi
