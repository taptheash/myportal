// Shared helpers for the ADS-B proxy functions. Files starting with "_" in
// api/ are not deployed as their own endpoints by Vercel.

function num(v) {
  return typeof v === 'number' && isFinite(v) ? v : null;
}

function normalize(a) {
  const alt = a.alt_baro === 'ground' ? 0 : num(a.alt_baro) ?? num(a.alt_geom);
  return {
    hex: String(a.hex || '').toLowerCase(),
    callsign: String(a.flight || '').trim() || null,
    reg: a.r || null,
    type: a.t || null,
    alt,                                   // feet (barometric); 0 = on the ground
    onGround: a.alt_baro === 'ground',
    gs: num(a.gs),                         // knots
    track: num(a.track) ?? num(a.true_heading) ?? num(a.mag_heading), // degrees
    vs: num(a.baro_rate) ?? num(a.geom_rate), // ft/min
    lat: num(a.lat),
    lon: num(a.lon),
    squawk: a.squawk || null,
    category: a.category || null,
    military: typeof a.dbFlags === 'number' ? (a.dbFlags & 1) === 1 : false,
    seen: num(a.seen_pos) ?? num(a.seen),
  };
}

module.exports = { num, normalize };

// The free ADS-B feeds refuse requests from Cloudflare's servers (Dec 2026),
// so when ADSB_PROXY_URL is set each feed is first fetched through Doug's
// home proxy (Raspberry Pi behind a Cloudflare Tunnel; source in
// pi-proxy/adsb_proxy/), then directly as a fallback.
//   GET {ADSB_PROXY_URL}/{feed}/{path}   header X-Proxy-Key: {ADSB_PROXY_KEY}
// feed is one of: lol (api.adsb.lol), live (api.airplanes.live), fi (opendata.adsb.fi/api)
const FEED_BASE = {
  lol: 'https://api.adsb.lol',
  live: 'https://api.airplanes.live',
  fi: 'https://opendata.adsb.fi/api',
};
const FEED_NAME = { lol: 'adsb.lol', live: 'airplanes.live', fi: 'adsb.fi' };
const UA = { 'User-Agent': 'MyPortal (personal homepage)' };

async function tryJson(url, headers) {
  const resp = await fetch(url, { headers, redirect: 'manual' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const text = await resp.text();
  try { return JSON.parse(text); } catch { throw new Error(`not JSON: ${text.slice(0, 60)}`); }
}

// Fetch `path` (starting with /v2/...) from each feed in turn until one
// answers. Returns { data, source }; throws with every feed's error if all fail.
async function feedJson(paths) {
  const proxy = (process.env.ADSB_PROXY_URL || '').replace(/\/+$/, '');
  const key = process.env.ADSB_PROXY_KEY || '';
  const errors = [];
  for (const [feed, path] of Object.entries(paths)) {
    if (proxy) {
      try {
        return { data: await tryJson(`${proxy}/${feed}${path}`, { ...UA, 'X-Proxy-Key': key }), source: `${FEED_NAME[feed]} via home`, skipped: errors };
      } catch (err) {
        errors.push(`${FEED_NAME[feed]} via home: ${err.message || err}`);
      }
    }
    try {
      return { data: await tryJson(FEED_BASE[feed] + path, UA), source: FEED_NAME[feed], skipped: errors };
    } catch (err) {
      errors.push(`${FEED_NAME[feed]}: ${err.message || err}`);
    }
  }
  throw new Error(errors.join('; '));
}

module.exports.feedJson = feedJson;
