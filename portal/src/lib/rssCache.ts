import { paywallSites, siteFor, isMembersOnly } from './paywall';

// Fetches an RSS feed via rss2json.com (handles CORS + XML->JSON conversion)
// and caches the result in localStorage so repeated page loads don't
// re-hit the API within maxAgeMs.

interface CacheEntry {
  timestamp: number;
  data: any[];
}


// Some publishers (Entertainment Weekly does this to italicize show titles)
// embed HTML markup directly in their RSS <title> text — e.g. a title
// containing literal <i><em>Lanterns</em></i>. When that markup is
// XML-escaped inside the feed and rss2json passes it through without fully
// unescaping it, the result is literal "&lt;i&gt;&lt;em&gt;" text showing
// up on screen instead of either real formatting or clean plain text.
// This decodes those entities and then strips any resulting tags, so
// titles always render as plain text regardless of what the source feed
// embedded.
function decodeEntities(text: string): string {
  // A detached <textarea> decodes every named AND numeric entity (&#8217;,
  // &#x2019;, &nbsp;, &hellip;, ...) without parsing or running any markup.
  // The old hand-rolled list only handled five entities, so curly quotes and
  // dashes from many feeds showed up as literal "&#8217;" text.
  if (typeof document === 'undefined') return text;
  const el = document.createElement('textarea');
  el.innerHTML = text;
  return el.value;
}

function cleanTitle(raw: string): string {
  // Decode, strip any tags that were hiding behind escaped markup, then
  // decode once more for double-escaped feeds (&amp;#8217;).
  return decodeEntities(decodeEntities(raw).replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

// --- Feed health ---------------------------------------------------------
// Per-browser record of each feed's last real network result, so the News
// tabs can show which sources are working and which have died. Cache hits
// don't count; only actual fetches update it. Stored under 'feed-health',
// which is not synced and not user data.

export interface FeedHealthEntry {
  name?: string;
  lastOk?: number;      // ms timestamp of the last successful fetch
  lastError?: number;   // ms timestamp of the last failed fetch
  error?: string;       // message from the last failure
  items?: number;       // how many items the last success returned
}
const HEALTH_KEY = 'feed-health';

export function getFeedHealth(): Record<string, FeedHealthEntry> {
  try { return JSON.parse(localStorage.getItem(HEALTH_KEY) || '{}') || {}; } catch { return {}; }
}

function recordFeedHealth(url: string, patch: FeedHealthEntry) {
  try {
    const all = getFeedHealth();
    all[url] = { ...all[url], ...patch };
    localStorage.setItem(HEALTH_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('feed-health', { detail: { url } }));
  } catch { /* not fatal */ }
}

// The portal only shows articles you can read. Anything whose link is on the
// paywalled-sites list (News > the lock button in the toolbar) is dropped, from
// every tab, My News, the Daily Brief and custom feeds alike. It is applied
// after the cache is read, so editing the list takes effect without a refetch.
function dropPaywalled<T extends { link?: string }>(items: T[]): T[] {
  const sites = paywallSites();
  return items.filter((i) => !i.link || (!siteFor(i.link, sites) && !isMembersOnly(i.link)));
}

export async function fetchRssWithCache(
  cacheKey: string,
  feedUrl: string,
  count: number,
  maxAgeMs: number,
  force: boolean = false,
  sourceName?: string
): Promise<any[]> {
  if (!force) {
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const entry: CacheEntry = JSON.parse(cached);
        if (Date.now() - entry.timestamp < maxAgeMs) {
          return dropPaywalled(entry.data);
        }
      }
    } catch {
      // corrupted cache entry, fall through to fetch
    }
  }

  // Goes through our own /api/rss function so the rss2json key stays on the
  // server. A forced refresh adds a unique param so it can't be served from
  // the function's short edge cache.
  const params = new URLSearchParams({ rss_url: feedUrl, count: String(count) });
  if (force) params.set('_', String(Date.now()));

  let items: any[];
  try {
    const response = await fetch(`/api/rss?${params.toString()}`);
    if (!response.ok && response.status !== 422) throw new Error(`Feed request failed (HTTP ${response.status})`);
    const json = await response.json();
    if (json.status !== 'ok') throw new Error(json.message || 'RSS feed error');

    items = (json.items || [])
      .slice(0, count)
      .map((item: any) => ({ ...item, title: item.title ? cleanTitle(item.title) : item.title }));
  } catch (err) {
    recordFeedHealth(feedUrl, { name: sourceName, lastError: Date.now(), error: err instanceof Error ? err.message : String(err) });
    throw err;
  }
  recordFeedHealth(feedUrl, { name: sourceName, lastOk: Date.now(), items: items.length, ...(items.length === 0 ? { error: 'Feed returned no items', lastError: Date.now() } : {}) });

  try {
    localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data: items }));
  } catch {
    // localStorage full — not fatal
  }

  return dropPaywalled(items);
}

export interface NewsSource {
  name: string;
  url: string;
}

// Randomly selects `count` sources from a pool — a different combination
// each time this runs, which in practice means each poll cycle (every
// ~hour, matching the outer widget's refresh interval).
function pickRandomSources(pool: NewsSource[], count: number): NewsSource[] {
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(count, pool.length));
}

// Fetched once per source at a generous fixed size, then re-sliced purely
// for display based on whatever count is currently requested. This is
// deliberately NOT scaled to the requested total — doing that previously
// caused uneven jumps (e.g. for 3 sources, requesting 10, 11, or 12 all
// rounded up to the same per-source fetch size, but crossing to 13 jumped
// to a bigger one, so a single click could suddenly surface several extra
// articles at once). A stable, generous pool means clicking + always
// reveals exactly one more article, evenly, up to the pool's real size.
const PER_SOURCE_POOL_SIZE = 20;

// Fetches a random subset of sources from the pool, tags each article with
// which outlet it came from, and merges them into one list sorted by
// recency. Each source still goes through the same per-source cache as
// fetchRssWithCache (title cleaning included), so this doesn't multiply
// real network calls beyond what the random subset actually needs.
export async function fetchMergedRssWithCache(
  categoryKey: string,
  pool: NewsSource[],
  sourcesPerRefresh: number,
  totalCount: number,
  maxAgeMs: number,
  force: boolean = false
): Promise<Array<any & { sourceName: string }>> {
  const chosen = pickRandomSources(pool, sourcesPerRefresh);

  const results = await Promise.allSettled(
    chosen.map(async (source) => {
      const items = await fetchRssWithCache(
        `rss-${categoryKey}-${source.name}`,
        source.url,
        PER_SOURCE_POOL_SIZE,
        maxAgeMs,
        force,
        source.name
      );
      return items.map((item) => ({ ...item, sourceName: source.name }));
    })
  );

  // Log which outlet failed, so a feed that has quietly died (AP News, for
  // example) shows up in the browser console instead of just thinning out the list.
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      // eslint-disable-next-line no-console
      console.warn(`[news] ${chosen[i].name} feed failed (${chosen[i].url}):`, r.reason?.message || r.reason);
    }
  });

  const merged = results
    .filter((r): r is PromiseFulfilledResult<any[]> => r.status === 'fulfilled')
    .flatMap((r) => r.value);

  // Some feeds re-list the same story (a syndicated wire piece, or the feed
  // itself repeating an entry), and a source can occasionally appear twice
  // in `chosen` if the pool is small relative to sourcesPerRefresh. Dedupe
  // by link — the stable per-article identifier — falling back to title
  // for the rare item with no link, so real duplicates never reach display.
  const seen = new Set<string>();
  const deduped = merged.filter((item) => {
    const key = item.link || item.title;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  deduped.sort((a, b) => new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime());

  return deduped.slice(0, totalCount);
}
