# MyPortal ADS-B proxy (Home Assistant add-on)

The free ADS-B feeds refuse Cloudflare's servers, so the portal Worker fetches
them through this add-on on Doug's Raspberry Pi (Home Assistant OS). It is a
tiny keyed proxy on HA's internal add-on network (no port opened on the LAN),
published by the existing Cloudflared add-on (tunnel `homeassistant-pi5`, same
pattern as rainbird-bridge) at https://adsb.taptheash.us.

Setup
1. Copy the `adsb_proxy/` folder to `/addons/adsb_proxy` on the Pi, then
   Settings → Add-ons → Add-on store → ⋮ → Check for updates → Local add-ons →
   MyPortal ADS-B proxy → Install.
2. Configuration tab: `proxy_key` = a long random string. Start; Start on boot on.
3. Cloudflared add-on → Configuration → additional_hosts, add:
   `- hostname: adsb.taptheash.us` / `service: http://local-adsb-proxy:8787`
   then restart the Cloudflared add-on (home.taptheash.us blips briefly).
4. Worker `myportal` secrets: `ADSB_PROXY_URL=https://adsb.taptheash.us`,
   `ADSB_PROXY_KEY` = same as proxy_key.
5. Check: https://adsb.taptheash.us/health says `ok`; /api/flights reports
   `source: "... via home"`.
