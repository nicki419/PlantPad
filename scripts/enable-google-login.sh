#!/usr/bin/env bash
# Enable Google sign-in for the host deployment from a handoff file, without the
# client secret ever passing through chat or a command line.
#
# Expects ~/.hermes/secrets/plantpad_google.env with exactly:
#   PLANTPAD_GOOGLE_CLIENT_ID=....apps.googleusercontent.com
#   PLANTPAD_GOOGLE_CLIENT_SECRET=GOCSPX-...
#
# Usage: scripts/enable-google-login.sh [--account email@example.com] [--apply]
#   Without --apply it only reports what it would change.
set -euo pipefail

HANDOFF="${HOME}/.hermes/secrets/plantpad_google.env"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
ENVFILE="${REPO}/.env"
APP_URL="https://plantpad.dreamsasi.de"
APPLY=0
ACCOUNT=""

while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --account) ACCOUNT="${2:-}"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

if [ ! -f "$HANDOFF" ]; then
  echo "missing $HANDOFF" >&2
  echo "create it with PLANTPAD_GOOGLE_CLIENT_ID= and PLANTPAD_GOOGLE_CLIENT_SECRET= lines" >&2
  exit 1
fi

cid="$(grep -E '^PLANTPAD_GOOGLE_CLIENT_ID=' "$HANDOFF" | cut -d= -f2- | tr -d '\r' | xargs)"
csec="$(grep -E '^PLANTPAD_GOOGLE_CLIENT_SECRET=' "$HANDOFF" | cut -d= -f2- | tr -d '\r' | xargs)"

[ -n "$cid" ] || { echo "client id is empty in $HANDOFF" >&2; exit 1; }
[ -n "$csec" ] || { echo "client secret is empty in $HANDOFF" >&2; exit 1; }
case "$cid" in *.apps.googleusercontent.com) ;; *) echo "client id does not look like an OAuth client id" >&2; exit 1 ;; esac
case "$csec" in GOCSPX-*) ;; *) echo "warning: secret does not start with GOCSPX- (continuing)" >&2 ;; esac

echo "client id : ${cid:0:18}... (${#cid} chars)"
echo "secret    : set (${#csec} chars)"
echo "redirect  : ${APP_URL}/api/auth/google/callback"
[ -n "$ACCOUNT" ] && echo "account   : ${ACCOUNT}"

if [ "$APPLY" != "1" ]; then
  echo "dry run — re-run with --apply to write .env and recreate the container"
  exit 0
fi

# Write values with python so the secret never appears in ps or shell history.
CID="$cid" CSEC="$csec" ENVFILE="$ENVFILE" ACCOUNT="$ACCOUNT" python3 - <<'PY'
import os, pathlib, re
p = pathlib.Path(os.environ['ENVFILE'])
text = p.read_text()
def setkv(text, key, val):
    pat = re.compile(rf'^{re.escape(key)}=.*$', re.M)
    line = f'{key}={val}'
    return pat.sub(line, text) if pat.search(text) else text.rstrip('\n') + '\n' + line + '\n'
text = setkv(text, 'PLANTPAD_GOOGLE_CLIENT_ID', os.environ['CID'])
text = setkv(text, 'PLANTPAD_GOOGLE_CLIENT_SECRET', os.environ['CSEC'])
text = setkv(text, 'PLANTPAD_APP_URL', 'https://plantpad.dreamsasi.de')
if os.environ.get('ACCOUNT'):
    text = setkv(text, 'PLANTPAD_ADMIN_EMAIL', os.environ['ACCOUNT'])
p.write_text(text)
p.chmod(0o600)
print('env updated:', [l.split('=')[0] for l in text.splitlines() if l and not l.startswith('#')])
PY

cd "$REPO"
sg docker -c "docker compose -f docker-compose.host.yml up -d --force-recreate" >/dev/null
sleep 8

if [ -n "$ACCOUNT" ]; then
  # Point the bootstrap admin at the Google account that will sign in. Runs after
  # the recreate so the app is up; the row update is idempotent.
  sg docker -c "docker exec -i -e ACCOUNT='$ACCOUNT' plantpad python -" <<'PY'
import os, sqlite3
email = os.environ['ACCOUNT'].strip().lower()
c = sqlite3.connect('/data/auth.db')
row = c.execute('SELECT id FROM users WHERE email = ?', (email,)).fetchone()
admin = c.execute("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").fetchone()
if row:
    print('account already present as user', row[0])
elif admin:
    c.execute('UPDATE users SET email = ? WHERE id = ?', (email, admin[0]))
    c.commit()
    print('admin user', admin[0], 'now uses', email)
else:
    print('no admin row to update')
print(c.execute('SELECT id,email,role,google_id IS NULL FROM users').fetchall())
PY
fi

echo "auth config:"
curl -s http://127.0.0.1:13000/api/auth/config; echo
echo "users:"
sg docker -c "docker exec plantpad python -c \"import sqlite3;c=sqlite3.connect('/data/auth.db');print(c.execute('select id,email,role,password_hash is null,google_id is null from users').fetchall())\""
