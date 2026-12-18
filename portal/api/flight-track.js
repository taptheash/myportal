// Vercel Serverless Function — find ONE aircraft anywhere, by callsign or
// registration, for the Flights "Track a flight" watch list.
//
// GET /api/flight-track?callsign=DAL1234
// GET /api/flight-track?reg=N123DL
//
// Same free community feeds as /api/flights (adsb.lol, airplanes.live,
// adsb.fi). Returns { found: false } when the aircraft isn't currently
// transmitting (not airborne yet, parked, or out of receiver coverage).

const { normalize, feedJson } = require('./_adsb');

const PATHS = {
  cs: (v) => ({ fi: `/v2/callsign/${v}`, lol: `/v2/callsign/${v}`, live: `/v2/callsign/${v}` }),
  reg: (v) => ({ fi: `/v2/registration/${v}`, lol: `/v2/reg/${v}`, live: `/v2/reg/${v}` }),
};

module.exports = async (req, res) => {
  const callsign = String(req.query.callsign || '').trim().toUpperCase();
  const reg = String(req.query.reg || '').trim().toUpperCase();
  const kind = callsign ? 'cs' : 'reg';
  const value = callsign || reg;
  if (!/^[A-Z0-9-]{2,10}$/.test(value)) return res.status(400).json({ error: 'Give a callsign or registration' });

  try {
    const { data, source, skipped } = await feedJson(PATHS[kind](encodeURIComponent(value)));
    const list = (Array.isArray(data.ac) ? data.ac : Array.isArray(data.aircraft) ? data.aircraft : [])
      .map(normalize)
      .filter((a) => a.lat !== null && a.lon !== null);
    res.setHeader('Cache-Control', 'public, s-maxage=8, stale-while-revalidate=20');
    if (!list.length) return res.status(200).json({ found: false, source, now: Date.now() });
    // Most recently heard position wins if a callsign matched more than one.
    list.sort((a, b) => (a.seen ?? 99) - (b.seen ?? 99));
    return res.status(200).json({ found: true, source, now: Date.now(), aircraft: list[0] });
  } catch (err) {
    return res.status(502).json({ error: err.message || String(err) });
  }
};
