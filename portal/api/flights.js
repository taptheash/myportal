// Vercel Serverless Function — live aircraft around a point, for the
// Flights (FlightWall) section.
//
// GET /api/flights?lat=43.3151&lon=-71.6206&dist=13   (dist in nautical miles, max 100)
//
// Uses the free community ADS-B feeds adsb.lol, falling back to
// airplanes.live and then adsb.fi. Both use the readsb JSON format, need no key and have no
// daily cap. Proxied server-side so the browser has one stable, cached
// endpoint and neither feed sees a stream of requests from every tab.

const { normalize, feedJson } = require('./_adsb');

module.exports = async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const dist = Math.min(100, Math.max(1, Math.round(Number(req.query.dist) || 15)));
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return res.status(400).json({ error: 'lat and lon are required' });
  }
  const la = lat.toFixed(4);
  const lo = lon.toFixed(4);

  try {
    const { data, source, skipped } = await feedJson({
      lol: `/v2/lat/${la}/lon/${lo}/dist/${dist}`,
      live: `/v2/point/${la}/${lo}/${dist}`,
      fi: `/v2/lat/${la}/lon/${lo}/dist/${dist}`,
    });
    const list = Array.isArray(data.ac) ? data.ac : Array.isArray(data.aircraft) ? data.aircraft : [];
    const aircraft = list.map(normalize).filter((a) => a.lat !== null && a.lon !== null);
    // Positions change every few seconds; a short shared cache keeps
    // several open tabs from multiplying requests to the feed.
    res.setHeader('Cache-Control', 'public, s-maxage=8, stale-while-revalidate=20');
    return res.status(200).json({ source, ...(skipped.length ? { skipped } : {}), now: Date.now(), aircraft });
  } catch (err) {
    return res.status(502).json({ error: err.message || String(err) });
  }
};
