#!/usr/bin/env python3
"""Tiny ADS-B feed proxy for MyPortal, run on Doug's Raspberry Pi.

The free ADS-B feeds refuse requests from Cloudflare's servers, so the
portal's Worker asks this proxy (reached through a Cloudflare Tunnel) and the
request goes out from the home internet connection instead.

  GET /{feed}/{path}   header X-Proxy-Key: <ADSB_PROXY_KEY>
  feed: lol -> api.adsb.lol, live -> api.airplanes.live, fi -> opendata.adsb.fi/api
  GET /health          -> ok (no key needed)

Only those three hosts and only /v2/ paths are forwarded. Python stdlib only.
Key: ADSB_PROXY_KEY env, or proxy_key in /data/options.json (Home Assistant add-on).
Env: PORT (default 8787), HOST (default 127.0.0.1).
"""
import hmac
import json
import os
import re
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEY = os.environ.get("ADSB_PROXY_KEY", "")
if not KEY and os.path.exists("/data/options.json"):
    with open("/data/options.json") as f:
        KEY = json.load(f).get("proxy_key", "")
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8787"))
BASES = {
    "lol": "https://api.adsb.lol",
    "live": "https://api.airplanes.live",
    "fi": "https://opendata.adsb.fi/api",
}
PATH_OK = re.compile(r"^/(lol|live|fi)(/v2/[A-Za-z0-9/._,\-]+)$")


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, b"ok", "text/plain")
        if not KEY or not hmac.compare_digest(self.headers.get("X-Proxy-Key", ""), KEY):
            return self._send(401, b'{"error":"bad key"}')
        m = PATH_OK.match(self.path)
        if not m:
            return self._send(404, b'{"error":"not found"}')
        url = BASES[m.group(1)] + m.group(2)
        req = urllib.request.Request(url, headers={"User-Agent": "MyPortal home proxy (personal use)"})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return self._send(r.status, r.read())
        except urllib.error.HTTPError as e:
            return self._send(e.code, b'{"error":"upstream HTTP %d"}' % e.code)
        except Exception:
            return self._send(502, b'{"error":"upstream unreachable"}')

    def log_message(self, *args):
        pass  # keep the Pi's logs quiet


if __name__ == "__main__":
    if not KEY:
        raise SystemExit("Set ADSB_PROXY_KEY")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
