#!/usr/bin/env bash
# External verification for the PlantPad MCP endpoint (https://mcp.dreamsasi.de).
#
#   deploy/mcp/verify.sh                 # health + unauthenticated gate
#   deploy/mcp/verify.sh <bearer-token>  # also runs an authenticated initialize
#
# Probes the edge the way an internet client does: it resolves the hostname via
# Cloudflare's DoH API and pins the answer with --resolve, so a split-horizon or
# LAN-local override on this host cannot mask a broken tunnel.
#
# Exit code 0 only if every requested check passed.
set -uo pipefail

HOST="${PLANTPAD_MCP_HOSTNAME:-mcp.dreamsasi.de}"
BASE="https://${HOST}"
TOKEN="${1:-}"
fail=0

note() { printf '\n== %s ==\n' "$*"; }
ok()   { printf 'PASS  %s\n' "$*"; }
bad()  { printf 'FAIL  %s\n' "$*"; fail=1; }

note "resolve ${HOST} through 1.1.1.1/Cloudflare DoH"
IP=$(curl -sS -H 'accept: application/dns-json' \
      "https://cloudflare-dns.com/dns-query?name=${HOST}&type=A" \
      | python3 -c 'import json,sys; print(next((a["data"] for a in json.load(sys.stdin).get("Answer",[]) if a["type"]==1),""))' 2>/dev/null)
if [ -n "$IP" ]; then ok "${HOST} -> ${IP}"; else bad "${HOST} does not resolve (tunnel rule missing?)"; exit 1; fi
CURL=(curl -sS --resolve "${HOST}:443:${IP}" --max-time 20)

note "container port must not be published on the host"
if ss -ltn 2>/dev/null | grep -qE '(:|\.)3100[[:space:]]'; then
  bad "something listens on host port 3100"
else
  ok "nothing listens on host port 3100"
fi

note "tunnel rule exists and points at the MCP upstream"
if command -v dockflare >/dev/null 2>&1; then
  if dockflare rules 2>/dev/null | grep -qE "^${HOST//./\\.}[[:space:]]"; then
    ok "dockflare rule for ${HOST} is present"
  else
    bad "no dockflare rule for ${HOST}"
  fi
else
  printf 'SKIP  dockflare CLI not on PATH\n'
fi

note "GET ${BASE}/healthz"
code=$("${CURL[@]}" -o /tmp/mcp-health.$$ -w '%{http_code}' "${BASE}/healthz")
body=$(head -c 200 /tmp/mcp-health.$$ 2>/dev/null); rm -f /tmp/mcp-health.$$
if [ "$code" = "200" ]; then ok "healthz ${code} ${body}"; else bad "healthz ${code} ${body}"; fi

note "POST ${BASE}/mcp without a bearer token must be 401"
hdrs=$("${CURL[@]}" -D - -o /tmp/mcp-denied.$$ -w '\n%{http_code}' -X POST "${BASE}/mcp" \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"verify","version":"0"}}}')
code=$(printf '%s' "$hdrs" | tail -n1)
challenge=$(printf '%s' "$hdrs" | grep -i '^www-authenticate:' | tr -d '\r')
if [ "$code" = "401" ]; then ok "unauthenticated /mcp -> 401 (${challenge:-no WWW-Authenticate header})"; else bad "unauthenticated /mcp -> ${code} (expected 401)"; fi
if printf '%s' "$hdrs" | grep -qi '^location:.*cloudflareaccess'; then bad "edge redirected to Access SSO — MCP clients cannot follow that"; fi
rm -f /tmp/mcp-denied.$$

if [ -n "$TOKEN" ]; then
  note "POST ${BASE}/mcp with a PlantPad bearer token"
  code=$("${CURL[@]}" -o /tmp/mcp-auth.$$ -w '%{http_code}' -X POST "${BASE}/mcp" \
    -H "authorization: Bearer ${TOKEN}" \
    -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
    -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"verify","version":"0"}}}')
  body=$(head -c 300 /tmp/mcp-auth.$$ 2>/dev/null); rm -f /tmp/mcp-auth.$$
  if [ "$code" = "200" ]; then ok "authenticated initialize 200 ${body}"; else bad "authenticated initialize ${code} ${body}"; fi
else
  printf '\nSKIP  authenticated initialize (no token argument)\n'
fi

printf '\n%s\n' "$([ "$fail" -eq 0 ] && echo 'all checks passed' || echo 'FAILURES above')"
exit "$fail"
