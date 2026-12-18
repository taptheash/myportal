# MyPortal ADS-B proxy (Home Assistant add-on)

The free ADS-B feeds refuse Cloudflare's servers, so the portal Worker fetches
them through this add-on on Doug's Raspberry Pi (Home Assistant OS). The add-on
runs a tiny keyed proxy on localhost plus `cloudflared`, which publishes it at
https://adsb.taptheash.us through a Cloudflare Tunnel. Nothing is opened on the
home network.

Setup
1. Cloudflare Zero Trust → Networks → Tunnels → create tunnel `adsb-proxy`
   (Cloudflared). Copy its token. Public hostname: `adsb.taptheash.us` →
   service `http://localhost:8787`.
2. Put the `adsb_proxy/` folder in `/addons/adsb_proxy` on the Pi
   (Samba share or File editor add-on), then Settings → Add-ons → Add-on store
   → ⋮ → Check for updates → Local add-ons → MyPortal ADS-B proxy → Install.
3. Configuration tab: `proxy_key` = a long random string, `tunnel_token` =
   the token from step 1. Start; turn on Start on boot and Watchdog.
4. Worker `myportal` secrets: `ADSB_PROXY_URL=https://adsb.taptheash.us`,
   `ADSB_PROXY_KEY` = same as proxy_key.
5. Check: https://adsb.taptheash.us/health says `ok`; the Flights page shows
   aircraft and the API reports `source: "... via home"`.
