# MyPortal (portal.taptheash.us)

Doug's personal browser homepage. React + TypeScript + Tailwind (Create React App) in `portal/`; serverless functions in `portal/api/`. Hosting is moving from Vercel to a Cloudflare Worker (`wrangler.jsonc`, `worker/index.js` adapts the Node-style handlers in `api/`), Dec 2026. Detailed current state: the Personal web portal project doc `claude/CURRENT_STATE_2026-10.md`.

## Workflow (applies to every change)

- **One place for edits: GitHub `main`.** Claude works in a fresh clone of this repo in its cloud workspace, not in Doug's local folder and not through the GitHub website. Edits on the website plus local commits were what caused the old "always pull --rebase" divergence.
- **Before every push run `npm run check`** (from `portal/`; CRA with CI=true, so ESLint warnings such as import/first fail the build). It builds the same way the host does. If it fails, fix it; never push a red build and "retry".
- Commit with a plain-English message saying what changed for Doug, then push straight to `main`. Vercel deploys automatically from GitHub.
- After pushing, confirm the deploy went green (Vercel dashboard or connector) before telling Doug it's live. If it isn't showing, check the deployed commit and try a hard refresh before assuming the code is wrong.
- Doug working on his PC: run `ship "what changed"` from the repo folder (`ship.bat`). It pulls first, runs the check, commits everything and pushes; it stops and pushes nothing if any step fails. Pull before editing locally.
- Never commit secrets: `.env*` files stay out of git; keys go in the Vercel dashboard.

## Project rules and pitfalls

- Never add features without asking; agree the approach before writing code.
- Use the real filenames (no numbered prefixes or `_final` suffixes). Watch for `src/App.tsx` vs `src/components/App.tsx`: when a fix doesn't show up, check which file is actually used.
- Vercel: Root Directory must be `portal`. Cloudflare DNS for the domain must be DNS-only (proxied breaks Vercel SSL).
- Don't gate the whole site behind a sign-in or backend that isn't fully provisioned yet; it locks Doug out of the live site.
- ESPN: in-season schedules need `seasontype=2&limit=100`; live scores come from the scoreboard endpoint. Broadcast field differs: scoreboard `broadcasts[0].names[0]`, team schedule `broadcasts[0].media.shortName`.
- localStorage cache keys must include the date (or whatever makes the data roll over), or stale data is served silently.
- RSS sources break often; keep the multi-source merge with dedupe. News must never show paywalled sources.
- Doug uses Firefox: features must work there.
