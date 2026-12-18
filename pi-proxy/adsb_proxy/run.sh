#!/bin/sh
# Start the proxy (localhost only), then the Cloudflare Tunnel that exposes it.
TOKEN=$(jq -r '.tunnel_token // ""' /data/options.json)
KEY=$(jq -r '.proxy_key // ""' /data/options.json)
if [ -z "$KEY" ] || [ -z "$TOKEN" ]; then
  echo "Set proxy_key and tunnel_token on the add-on's Configuration tab." >&2
  exit 1
fi
python3 /adsb_proxy.py &
exec cloudflared --no-autoupdate tunnel run --token "$TOKEN"
