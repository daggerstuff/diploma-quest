#!/usr/bin/env bash
# Probe the public origin from outside. A Cloudflare challenge (403 with the
# cf-mitigated header or the challenge page) means the edge is up but the origin
# is unverified; only 5xx, an unreachable origin, or a non-challenge error fails.
set -euo pipefail

base="${1:-https://quest.pixelthis.app}"
ua='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36'
retry="${PROBE_RETRY:-2}"
paths=("/api/bootstrap" "/api/countdown" "/" "/ios" "/lock/")
fail=0

for path in "${paths[@]}"; do
  headers=$(mktemp)
  body=$(mktemp)
  code=$(curl -sS -A "$ua" -D "$headers" -o "$body" -w '%{http_code}' \
    --max-time 20 --retry "$retry" --retry-delay 3 "${base}${path}" || echo 000)
  if [ "$code" = "200" ]; then
    echo "$path -> 200"
  elif [ "$code" = "403" ] && { grep -qi '^cf-mitigated:[[:space:]]*challenge' "$headers" \
    || grep -qiE 'Just a moment|cf-chl-|Attention Required|Enable JavaScript and cookies' "$body"; }; then
    echo "$path -> 403 Cloudflare challenge (edge up, origin unverified)"
  else
    echo "$path -> $code"
    fail=1
  fi
  rm -f "$headers" "$body"
done

[ "$fail" = "0" ] || { echo "::error::a public route is not answering from outside"; exit 1; }
