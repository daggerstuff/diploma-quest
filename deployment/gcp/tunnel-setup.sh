#!/usr/bin/env bash
# Point quest.pixelthis.app at this host through a Cloudflare Tunnel.
#
# Only the quest.pixelthis.app DNS record is touched, and only after a tunnel
# run token is installed and the connector is active; apex, mail and every other
# pixelthis.app record are left alone. Run as root.
#
# Requires /opt/dq/secrets/cf-api-token with Tunnel:Edit + DNS:Edit and
# deployment/gcp/install-ops.sh to have installed cloudflared-dq.service.
#
# If the API token cannot read a tunnel run token (Cloudflare answers those
# endpoints with a hang rather than 403 for under-scoped tokens), this script
# stops before changing DNS and prints the manual step. That is the observed
# behaviour of the current token, which is why production currently terminates
# TLS on the host instead of using the tunnel.
set -euo pipefail

ACCOUNT=6c9200f8f880a7f846e70cda63baa1be
ZONE=25f876f8f9165ed036cf3af6eb51e788
HOSTNAME_=quest.pixelthis.app
TUNNEL_NAME=diploma-quest-gcp
TOKEN_FILE=/opt/dq/secrets/cf-api-token
API=https://api.cloudflare.com/client/v4
TOKEN_PATH=/etc/cloudflared/token

T=$(cat "$TOKEN_FILE")
api() { curl -sS --max-time 20 -H "Authorization: Bearer $T" -H 'Content-Type: application/json' "$@"; }

remediate() {
  cat >&2 <<EOF
Cannot provision the Cloudflare Tunnel with the available API token.

  reason: $1

Either:
  1. keep the current design (TLS terminates on this host, CNAME/A already
     correct) and do nothing; or
  2. open the Cloudflare dashboard, Networks -> Tunnels, select or create
     "$TUNNEL_NAME", and copy the connector token, then:
       install -d -m 750 -o root -g cloudflared /etc/cloudflared
       printf '%s' '<token>' > $TOKEN_PATH
       chown root:cloudflared $TOKEN_PATH && chmod 640 $TOKEN_PATH
       systemctl enable --now cloudflared-dq.service
       bash deployment/gcp/tunnel-setup.sh   # re-run to set DNS

No DNS record was changed.
EOF
  exit 2
}

api "$API/user/tokens/verify" | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("success") else 1)' \
  || remediate "the API token does not verify"

TID=$(api "$API/accounts/$ACCOUNT/cfd_tunnel?name=$TUNNEL_NAME&is_deleted=false" \
  | python3 -c 'import json,sys; r=json.load(sys.stdin).get("result") or []; print(r[0]["id"] if r else "")')

if [ -z "$TID" ]; then
  TID=$(api -X POST "$API/accounts/$ACCOUNT/cfd_tunnel" \
    --data "{\"name\":\"$TUNNEL_NAME\",\"config_src\":\"cloudflare\"}" \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["result"]["id"] if d.get("success") else "")') \
    || remediate "tunnel creation timed out or was refused"
  [ -n "$TID" ] || remediate "tunnel creation returned no tunnel id"
fi

if [ ! -s "$TOKEN_PATH" ]; then
  RUN_TOKEN=$(api "$API/accounts/$ACCOUNT/cfd_tunnel/$TID/token" \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["result"] if d.get("success") else "")') \
    || remediate "the run token for tunnel $TID could not be read"
  [ -n "$RUN_TOKEN" ] || remediate "the run token for tunnel $TID was empty"
  install -d -m 750 -o root -g cloudflared /etc/cloudflared
  umask 077
  printf '%s' "$RUN_TOKEN" > "$TOKEN_PATH"
  chown root:cloudflared "$TOKEN_PATH"
  chmod 640 "$TOKEN_PATH"
fi

api -X PUT "$API/accounts/$ACCOUNT/cfd_tunnel/$TID/configurations" --data "{
  \"config\": {\"ingress\": [
    {\"hostname\": \"$HOSTNAME_\", \"path\": \"/.well-known/acme-challenge/*\",
     \"service\": \"http://127.0.0.1:80\", \"originRequest\": {\"connectTimeout\": 10}},
    {\"hostname\": \"$HOSTNAME_\",
     \"service\": \"https://127.0.0.1:443\",
     \"originRequest\": {\"connectTimeout\": 10, \"keepAliveTimeout\": 90, \"noTLSVerify\": true}},
    {\"service\": \"http_status:404\"}
  ]}
}" | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("success") else 1)' \
  || remediate "the tunnel ingress configuration was rejected"

systemctl daemon-reload
systemctl enable --now cloudflared-dq.service
sleep 5
systemctl is-active cloudflared-dq.service >/dev/null \
  || remediate "cloudflared-dq.service did not stay active"

REC=$(api "$API/zones/$ZONE/dns_records?name=$HOSTNAME_" \
  | python3 -c 'import json,sys; r=json.load(sys.stdin).get("result") or []; print(r[0]["id"] if r else "")')
BODY="{\"type\":\"CNAME\",\"name\":\"$HOSTNAME_\",\"content\":\"$TID.cfargotunnel.com\",\"proxied\":true,\"ttl\":1,\"comment\":\"Diploma Quest on Google Cloud\"}"
if [ -n "$REC" ]; then
  api -X PUT "$API/zones/$ZONE/dns_records/$REC" --data "$BODY" > /dev/null
else
  api -X POST "$API/zones/$ZONE/dns_records" --data "$BODY" > /dev/null
fi

echo "tunnel=$TID hostname=$HOSTNAME_ origin=https://127.0.0.1:443 (acme via :80)"
