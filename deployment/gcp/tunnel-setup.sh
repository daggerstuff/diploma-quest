#!/usr/bin/env bash
# Point quest.pixelthis.app at this host through a Cloudflare Tunnel.
#
# Only the quest.pixelthis.app DNS record is touched; apex, mail and every
# other pixelthis.app record are left alone. Idempotent. Run as root.
#
# Requires /opt/dq/secrets/cf-api-token (Tunnel:Edit + DNS:Edit) and
# deployment/gcp/install-ops.sh to have installed cloudflared-dq.service.
set -euo pipefail

ACCOUNT=6c9200f8f880a7f846e70cda63baa1be
ZONE=25f876f8f9165ed036cf3af6eb51e788
HOSTNAME_=quest.pixelthis.app
TUNNEL_NAME=diploma-quest-gcp
TOKEN_FILE=/opt/dq/secrets/cf-api-token
API=https://api.cloudflare.com/client/v4

T=$(cat "$TOKEN_FILE")
api() { curl -sS --max-time 30 -H "Authorization: Bearer $T" -H 'Content-Type: application/json' "$@"; }

TID=$(api "$API/accounts/$ACCOUNT/cfd_tunnel?name=$TUNNEL_NAME&is_deleted=false" \
  | python3 -c 'import json,sys; r=json.load(sys.stdin).get("result") or []; print(r[0]["id"] if r else "")')
if [ -z "$TID" ]; then
  TID=$(api -X POST "$API/accounts/$ACCOUNT/cfd_tunnel" \
    --data "{\"name\":\"$TUNNEL_NAME\",\"config_src\":\"cloudflare\"}" \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["result"]["id"] if d.get("success") else "")')
  [ -n "$TID" ] || { echo "cannot create tunnel" >&2; exit 1; }
fi

api -X PUT "$API/accounts/$ACCOUNT/cfd_tunnel/$TID/configurations" --data '{
  "config": {"ingress": [
    {"hostname": "quest.pixelthis.app",
     "service": "http://127.0.0.1:8080",
     "originRequest": {"connectTimeout": 10, "keepAliveTimeout": 90}},
    {"service": "http_status:404"}
  ]}
}' | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("success") else 1)'

TOK=$(api "$API/accounts/$ACCOUNT/cfd_tunnel/$TID/token" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["result"] if d.get("success") else "")')
[ -n "$TOK" ] || { echo "cannot fetch tunnel token" >&2; exit 1; }
install -d -m 750 -o root -g cloudflared /etc/cloudflared
umask 077
printf '%s' "$TOK" > /etc/cloudflared/token
chown root:cloudflared /etc/cloudflared/token
chmod 640 /etc/cloudflared/token

REC=$(api "$API/zones/$ZONE/dns_records?name=$HOSTNAME_" \
  | python3 -c 'import json,sys; r=json.load(sys.stdin).get("result") or []; print(r[0]["id"] if r else "")')
if [ -n "$REC" ]; then
  api -X PUT "$API/zones/$ZONE/dns_records/$REC" \
    --data "{\"type\":\"CNAME\",\"name\":\"$HOSTNAME_\",\"content\":\"$TID.cfargotunnel.com\",\"proxied\":true,\"ttl\":1,\"comment\":\"Diploma Quest on Google Cloud\"}" \
    > /dev/null
else
  api -X POST "$API/zones/$ZONE/dns_records" \
    --data "{\"type\":\"CNAME\",\"name\":\"$HOSTNAME_\",\"content\":\"$TID.cfargotunnel.com\",\"proxied\":true,\"ttl\":1,\"comment\":\"Diploma Quest on Google Cloud\"}" \
    > /dev/null
fi

systemctl daemon-reload
systemctl enable --now cloudflared-dq.service
sleep 5
systemctl is-active cloudflared-dq.service
echo "tunnel=$TID hostname=$HOSTNAME_ origin=http://127.0.0.1:8080"
