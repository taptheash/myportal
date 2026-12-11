// Cloudflare Worker for MyPortal.
// - /api/* runs the existing Node-style handlers in ../api (written as Vercel functions: (req, res)).
//   A small adapter gives them the req/res shape they expect, so the handlers stay unchanged.
// - Everything else is the React build in ../build, served as static assets (SPA fallback).
// Secrets (API keys, Google service account, PORTAL_API_KEY) are Worker secrets; with nodejs_compat
// they appear on process.env, which is what the handlers read.

import airlineLogo from '../api/airline-logo.js';
import bingWallpaper from '../api/bing-wallpaper.js';
import calendarEvents from '../api/calendar/events.js';
import espn from '../api/espn.js';
import finnhub from '../api/finnhub.js';
import flightHistory from '../api/flight-history.js';
import flightRoute from '../api/flight-route.js';
import flightTrack from '../api/flight-track.js';
import flights from '../api/flights.js';
import rss from '../api/rss.js';
import stockChart from '../api/stock-chart.js';
import weather from '../api/weather.js';

const ROUTES = {
  'airline-logo': airlineLogo,
  'bing-wallpaper': bingWallpaper,
  'calendar/events': calendarEvents,
  espn,
  finnhub,
  'flight-history': flightHistory,
  'flight-route': flightRoute,
  'flight-track': flightTrack,
  flights,
  rss,
  'stock-chart': stockChart,
  weather,
};

async function toNodeReq(request, url) {
  const query = {};
  for (const [k, v] of url.searchParams) if (!(k in query)) query[k] = v;
  const headers = {};
  for (const [k, v] of request.headers) headers[k.toLowerCase()] = v;
  let body;
  if (!['GET', 'HEAD'].includes(request.method)) {
    const text = await request.text();
    if ((headers['content-type'] || '').includes('application/json')) {
      try { body = text ? JSON.parse(text) : {}; } catch { body = {}; }
    } else {
      body = text;
    }
  }
  return { method: request.method, url: url.pathname + url.search, query, headers, body };
}

function makeRes() {
  const res = {
    statusCode: 200,
    headers: new Headers(),
    body: null,
    done: false,
    status(code) { res.statusCode = code; return res; },
    setHeader(k, v) { res.headers.set(k, String(v)); return res; },
    getHeader(k) { return res.headers.get(k); },
    json(obj) {
      if (!res.headers.has('Content-Type')) res.headers.set('Content-Type', 'application/json; charset=utf-8');
      res.body = JSON.stringify(obj); res.done = true; return res;
    },
    send(b) {
      if (b instanceof Uint8Array || b instanceof ArrayBuffer) res.body = b;
      else if (typeof b === 'object' && b !== null) return res.json(b);
      else res.body = b == null ? null : String(b);
      res.done = true; return res;
    },
    end(b) { if (b != null) res.body = b; res.done = true; return res; },
  };
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.replace(/^\/api\//, '').replace(/\/+$/, '');
      const handler = ROUTES[name];
      if (!handler) {
        return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      }
      const res = makeRes();
      try {
        await handler(await toNodeReq(request, url), res);
      } catch (err) {
        console.error(`api/${name} failed`, err);
        if (!res.done) res.status(500).json({ error: err.message || 'Server error' });
      }
      return new Response(res.body, { status: res.statusCode, headers: res.headers });
    }
    return env.ASSETS.fetch(request);
  },
};
