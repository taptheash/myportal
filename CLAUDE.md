# MyPortal (portal.taptheash.us)

Doug's personal browser homepage. React + TypeScript + Tailwind (Create React App) in `portal/`; serverless functions in `portal/api/`. Hosted as the Cloudflare Worker `myportal` at portal.taptheash.us (moved from Vercel Dec 2026): `portal/wrangler.jsonc`, and `portal/worker/index.js` adapts the Node-style handlers in `portal/api/`. Secrets are runtime secrets on the Worker (Production), never Build variables. Detailed current state: the Personal web portal project doc `claude/CURRENT_STATE_2026-10.md`.

## Workflow (applies to every change)

- **One place for edits: GitHub `main`.** Claude works in a fresh clone of this repo in its cloud workspace, not in Doug's local folder and not through the GitHub website. Edits on the website plus local commits were what caused the old "always pull --rebase" divergence.
- **Before every push run `npm run check`** (from `portal/`; CRA with CI=true, so ESLint warnings such as import/first fail the build). It builds the same way the host does. If it fails, fix it; never push a red build and "retry".
- Commit with a plain-English message saying what changed for Doug, then push straight to `main`. Cloudflare Workers Builds deploys automatically from GitHub (root directory `/portal`).
- After pushing, confirm the deploy went green (Cloudflare dashboard → myportal → Deployments) before telling Doug it's live. If it isn't showing, check the deployed commit and try a hard refresh before assuming the code is wrong.
- Doug working on his PC: run `ship "what changed"` from the repo folder (`ship.bat`). It pulls first, runs the check, commits everything and pushes; it stops and pushes nothing if any step fails. Pull before editing locally.
- Never commit secrets: `.env*` files stay out of git; keys go in the Worker's runtime secrets in the Cloudflare dashboard.

## Project rules and pitfalls

- Never add features without asking; agree the approach before writing code.
- Use the real filenames (no numbered prefixes or `_final` suffixes). Watch for `src/App.tsx` vs `src/components/App.tsx`: when a fix doesn't show up, check which file is actually used.
- New API route: add the handler in `portal/api/` and register it in `ROUTES` in `portal/worker/index.js`. Yahoo Finance blocks Cloudflare's servers, which is one reason Stocks was removed (Dec 2026).
- Don't gate the whole site behind a sign-in or backend that isn't fully provisioned yet; it locks Doug out of the live site.
- ESPN: in-season schedules need `seasontype=2&limit=100`; live scores come from the scoreboard endpoint. Broadcast field differs: scoreboard `broadcasts[0].names[0]`, team schedule `broadcasts[0].media.shortName`.
- localStorage cache keys must include the date (or whatever makes the data roll over), or stale data is served silently.
- RSS sources break often; keep the multi-source merge with dedupe. News must never show paywalled sources.
- Doug uses Firefox: features must work there.

## Current state (Dec 18, 2026)

- Flights: the free ADS-B feeds block Cloudflare's servers, so `/api/flights` and `/api/flight-track` go through Doug's home proxy first: the `adsb_proxy` Home Assistant local add-on (source in `pi-proxy/`), published by the existing Cloudflared add-on (tunnel `homeassistant-pi5`, locally managed, `additional_hosts`) at `https://adsb.taptheash.us` -> `http://local-adsb-proxy:8787`. Worker secrets `ADSB_PROXY_URL`, `ADSB_PROXY_KEY` (same as the add-on's `proxy_key`). Feed order: adsb.fi, adsb.lol, airplanes.live; each via home, then direct. API responses carry `source` and a `skipped` list explaining failed attempts.
- As of Dec 18: adsb.fi via home works; adsb.lol returns 502 via home and 429 direct; airplanes.live returns 403 both ways. If Flights dies, check `adsb.taptheash.us/health`, the add-on, and the `skipped` field.
