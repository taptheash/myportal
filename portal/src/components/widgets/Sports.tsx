import React, { useState, useEffect, useRef } from 'react';
import { AlertCircle, Trash2, ArrowLeft, X, ChevronDown, ChevronRight } from 'lucide-react';
import { pickGames } from '../../lib/sportsGames';
import TeamHistory from './TeamHistory';

interface SportsProps {
  id: string;
  config: Record<string, any>;
  onUpdateConfig: (config: Record<string, any>) => void;
  isEditing: boolean;
}

interface TeamEntry {
  key: string;
  name: string;
  emoji: string;
  accent: string;
  sport: string;
  league: string;
  team: string; // ESPN team abbreviation, lowercase
}

interface TeamResult extends TeamEntry {
  record: string | null;
  status: 'loading' | 'ok' | 'error';
  line: string;
  detail: string;
  nextGame: string | null;
  isLive: boolean;
}

interface EspnLeagueTeam {
  id: string;
  abbreviation: string;
  displayName: string;
}

const LEAGUES: { label: string; sport: string; league: string; emoji: string }[] = [
  { label: 'NFL', sport: 'football', league: 'nfl', emoji: '🏈' },
  { label: 'NBA', sport: 'basketball', league: 'nba', emoji: '🏀' },
  { label: 'MLB', sport: 'baseball', league: 'mlb', emoji: '⚾' },
  { label: 'NHL', sport: 'hockey', league: 'nhl', emoji: '🏒' },
];

const ACCENT_COLORS = [
  'border-blue-700', 'border-red-600', 'border-green-600', 'border-yellow-500',
  'border-purple-600', 'border-orange-500', 'border-cyan-600', 'border-pink-600',
];

// New England's major pro teams — the default list before any customization.
export const DEFAULT_TEAMS: TeamEntry[] = [
  { key: 'nfl-ne',  name: 'Patriots', emoji: '🏈', accent: 'border-blue-700',   sport: 'football',   league: 'nfl', team: 'ne' },
  { key: 'mlb-bos', name: 'Red Sox',  emoji: '⚾', accent: 'border-red-600',    sport: 'baseball',   league: 'mlb', team: 'bos' },
  { key: 'nba-bos', name: 'Celtics',  emoji: '🏀', accent: 'border-green-600',  sport: 'basketball', league: 'nba', team: 'bos' },
  { key: 'nhl-bos', name: 'Bruins',   emoji: '🏒', accent: 'border-yellow-500', sport: 'hockey',     league: 'nhl', team: 'bos' },
];

function getScore(competitor: any): string {
  const s = competitor?.score;
  if (s === null || s === undefined) return '';
  if (typeof s === 'object') return s.displayValue ?? s.value ?? '';
  return String(s);
}

function formatEvent(nextEvent: any): { line: string; detail: string; isLive: boolean } {
  try {
    const comp = nextEvent?.competitions?.[0];
    const competitors = comp?.competitors || [];
    const shortName = nextEvent?.shortName || '';
    const state = comp?.status?.type?.state; // 'pre' | 'in' | 'post'

    let line = shortName || 'Upcoming game';
    let detail = comp?.status?.type?.shortDetail || comp?.status?.type?.detail || '';
    let isLive = false;

    if (state === 'in') {
      isLive = true;
      const home = competitors.find((c: any) => c.homeAway === 'home');
      const away = competitors.find((c: any) => c.homeAway === 'away');
      // ESPN's status.type carries the period ("3rd Quarter", "Top 5th",
      // "2nd Period", ...) and displayClock (time remaining in it)
      // separately — combine them explicitly rather than trusting
      // shortDetail's exact wording, which varies by sport.
      // ESPN's status.type.description is just "In Progress" during a game
      // (seen live: "10:09 left in In Progress"), so the period comes from
      // shortDetail, which ESPN words per sport ("10:09 - 2nd", "Top 5th",
      // "Q3 4:12", "Halftime").
      const shortDetail = comp?.status?.type?.shortDetail || '';
      const timeLeft = shortDetail && !/^in progress$/i.test(shortDetail) ? shortDetail : 'Live';
      detail = `Live: ${away?.team?.abbreviation ?? ''} ${getScore(away)} - ${getScore(home)} ${home?.team?.abbreviation ?? ''} · ${timeLeft}`;
    } else if (state === 'post') {
      const home = competitors.find((c: any) => c.homeAway === 'home');
      const away = competitors.find((c: any) => c.homeAway === 'away');
      detail = `Final: ${away?.team?.abbreviation ?? ''} ${getScore(away)} - ${getScore(home)} ${home?.team?.abbreviation ?? ''}`;
    }
    // state === 'pre' falls through here — line/detail already carry the
    // next scheduled matchup and its date/time straight from ESPN.

    return { line, detail: detail || 'Schedule pending', isLive };
  } catch {
    return { line: 'Schedule unavailable', detail: '', isLive: false };
  }
}

export default function Sports({ config, onUpdateConfig }: SportsProps) {
  const teams: TeamEntry[] = config.teams ?? DEFAULT_TEAMS;
  const teamsKey = teams.map((t) => t.key).join(',');

  const [results, setResults] = useState<TeamResult[]>(() =>
    teams.map((t) => ({ ...t, record: null, status: 'loading', line: '', detail: '', nextGame: null, isLive: false }))
  );
  // Mirrors `results` for the fast-poll effect below, so that effect can read
  // the current live/not-live state on each tick without needing `results`
  // in its dependency array (which would tear down and restart the 60s
  // interval on every single score update instead of ticking steadily).
  const resultsRef = useRef(results);
  resultsRef.current = results;

  // Which team cards have their season-results panel open
  const [openHistory, setOpenHistory] = useState<string[]>([]);
  const toggleHistory = (key: string) =>
    setOpenHistory((o) => (o.includes(key) ? o.filter((k) => k !== key) : [...o, key]));

  // Add-team flow state
  const [selectedLeague, setSelectedLeague] = useState<typeof LEAGUES[number] | null>(null);
  const [leagueTeams, setLeagueTeams] = useState<EspnLeagueTeam[]>([]);
  const [loadingLeagueTeams, setLoadingLeagueTeams] = useState(false);
  const [leagueTeamsError, setLeagueTeamsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    // Reset to a loading state for the CURRENT team list whenever it changes
    // (covers add/delete), then fetch fresh data for everyone — this is what
    // makes a newly added team pull its info immediately rather than waiting
    // for the next 15-minute poll.
    setResults(teams.map((t) => ({ ...t, record: null, status: 'loading', line: '', detail: '', nextGame: null, isLive: false })));

    const fetchTeam = async (t: TeamEntry) => {
      try {
        const res = await fetch(`/api/espn?path=${encodeURIComponent(`sports/${t.sport}/${t.league}/teams/${t.team}`)}`);
        if (!res.ok) throw new Error('fetch failed');
        const data = await res.json();
        const team = data?.team;
        const record = team?.record?.items?.[0]?.summary || null;
        const nextEvent = team?.nextEvent?.[0];

        // Show the same two things for every team: the live or most recent
        // game, and the next one. ESPN's "next event" alone moves on at
        // different times per league (see lib/sportsGames.ts), so read the full
        // schedule and the scoreboard instead. If either can't be read, fall
        // through to the older next-event logic below.
        const getJson = async (path: string) => {
          try {
            const r = await fetch(`/api/espn?path=${encodeURIComponent(path)}`);
            return r.ok ? await r.json() : null;
          } catch {
            return null;
          }
        };
        const [schedData, boardData] = await Promise.all([
          getJson(`sports/${t.sport}/${t.league}/teams/${t.team}/schedule`),
          getJson(`sports/${t.sport}/${t.league}/scoreboard`),
        ]);
        const picked = schedData?.events
          ? pickGames(schedData.events, boardData?.events ?? [], nextEvent, t.team, Date.now())
          : null;
        if (picked) {
          const main = formatEvent(picked.primary);
          let upNext: string | null = null;
          if (picked.next) {
            const up = formatEvent(picked.next);
            upNext = `Next: ${up.line} — ${up.detail}`;
          }
          if (!cancelled) {
            setResults((prev) => prev.map((r) => r.key === t.key
              ? { ...r, status: 'ok', record, line: main.line, detail: main.detail, nextGame: upNext, isLive: main.isLive }
              : r));
          }
          return;
        }

        if (!nextEvent) {
          if (!cancelled) {
            setResults((prev) => prev.map((r) => r.key === t.key
              ? { ...r, status: 'ok', record, line: 'No upcoming game', detail: 'Off-season or schedule pending', nextGame: null, isLive: false }
              : r));
          }
          return;
        }

        const state = nextEvent?.competitions?.[0]?.status?.type?.state;
        let eventForFormatting = nextEvent;

        // The team endpoint's nextEvent is built for schedule/record info, not
        // real-time in-game state — it doesn't reliably carry live scores.
        // The scoreboard endpoint is ESPN's actual live-score source, so pull
        // from there specifically while a game is in progress.
        if (state === 'in') {
          try {
            const sbRes = await fetch(`/api/espn?path=${encodeURIComponent(`sports/${t.sport}/${t.league}/scoreboard`)}`);
            if (sbRes.ok) {
              const sbData = await sbRes.json();
              const liveEvent = (sbData?.events || []).find((e: any) =>
                e?.competitions?.[0]?.competitors?.some(
                  (c: any) => c?.team?.abbreviation?.toLowerCase() === t.team
                )
              );
              if (liveEvent) eventForFormatting = liveEvent;
            }
          } catch {
            // fall through and use the team endpoint's own (possibly score-less) data
          }
        }

        const { line, detail, isLive } = formatEvent(eventForFormatting);
        let nextGame: string | null = null;

        // nextEvent stays pointed at the just-concluded game for a while
        // after it ends, rather than immediately advancing — so a Final
        // score alone gives no sense of what's coming up. Look at the
        // team's full schedule specifically to find the next 'pre' (not yet
        // started) game when the current one has already finished.
        if (state === 'post') {
          try {
            const schedRes = await fetch(`/api/espn?path=${encodeURIComponent(`sports/${t.sport}/${t.league}/teams/${t.team}/schedule`)}`);
            if (schedRes.ok) {
              const schedData = await schedRes.json();
              const events = schedData?.events || [];
              const upcoming = events.find(
                (e: any) => e?.competitions?.[0]?.status?.type?.state === 'pre'
              );
              if (upcoming) {
                const upcomingInfo = formatEvent(upcoming);
                nextGame = `Next: ${upcomingInfo.line} — ${upcomingInfo.detail}`;
              }
            }
          } catch {
            // schedule lookup failed — just show the final score, no next-game line
          }
        }

        if (!cancelled) {
          setResults((prev) => prev.map((r) => r.key === t.key ? { ...r, status: 'ok', record, line, detail, nextGame, isLive } : r));
        }
      } catch {
        if (!cancelled) {
          setResults((prev) => prev.map((r) => r.key === t.key ? { ...r, status: 'error' } : r));
        }
      }
    };

    teams.forEach((t) => fetchTeam(t));
    const interval = setInterval(() => teams.forEach((t) => fetchTeam(t)), 900000); // refresh every 15 min
    return () => { cancelled = true; clearInterval(interval); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamsKey]);

  // Fast 60s poll for score + clock, but only for teams currently mid-game —
  // the 15-min poll above already covers record/next-opponent lookups for
  // everyone else, so this stays lightweight (scoreboard only, no team/
  // schedule endpoints) and does nothing at all when nothing is live.
  useEffect(() => {
    let cancelled = false;

    const refreshLiveTeam = async (t: TeamEntry) => {
      try {
        const sbRes = await fetch(`/api/espn?path=${encodeURIComponent(`sports/${t.sport}/${t.league}/scoreboard`)}`);
        if (!sbRes.ok) return;
        const sbData = await sbRes.json();
        const liveEvent = (sbData?.events || []).find((e: any) =>
          e?.competitions?.[0]?.competitors?.some(
            (c: any) => c?.team?.abbreviation?.toLowerCase() === t.team
          )
        );
        if (!liveEvent) return;

        const { line, detail, isLive } = formatEvent(liveEvent);
        if (!cancelled) {
          setResults((prev) => prev.map((r) => r.key === t.key ? { ...r, line, detail, isLive } : r));
        }
      } catch {
        // a failed fast-poll tick just leaves the last-known score showing —
        // not worth surfacing as an error state for a background refresh
      }
    };

    const tick = () => {
      if (document.visibilityState !== 'visible') return; // skip while the tab is hidden
      resultsRef.current.filter((r) => r.isLive).forEach((r) => refreshLiveTeam(r));
    };

    const interval = setInterval(tick, 60000); // 60s while a game is in progress
    // Catch live scores up right away when the tab comes back into view.
    document.addEventListener('visibilitychange', tick);
    return () => { cancelled = true; clearInterval(interval); document.removeEventListener('visibilitychange', tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamsKey]);

  const pickLeague = async (lg: typeof LEAGUES[number]) => {
    setSelectedLeague(lg);
    setLeagueTeams([]);
    setLoadingLeagueTeams(true);
    setLeagueTeamsError(null);
    try {
      const res = await fetch(`/api/espn?path=${encodeURIComponent(`sports/${lg.sport}/${lg.league}/teams`)}`);
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      const rawList = data?.sports?.[0]?.leagues?.[0]?.teams ?? [];
      const list: EspnLeagueTeam[] = rawList
        .map((entry: any) => entry?.team)
        .filter(Boolean)
        .map((t: any) => ({ id: t.id, abbreviation: t.abbreviation, displayName: t.displayName }))
        .sort((a: EspnLeagueTeam, b: EspnLeagueTeam) => a.displayName.localeCompare(b.displayName));
      setLeagueTeams(list);
    } catch {
      setLeagueTeamsError('Could not load teams for this league. Try again.');
    } finally {
      setLoadingLeagueTeams(false);
    }
  };

  const addTeam = (espnTeam: EspnLeagueTeam) => {
    if (!selectedLeague) return;
    const key = `${selectedLeague.league}-${espnTeam.abbreviation.toLowerCase()}`;
    if (teams.some((t) => t.key === key)) return; // already added, no duplicate
    const accent = ACCENT_COLORS[teams.length % ACCENT_COLORS.length];
    const newTeam: TeamEntry = {
      key,
      name: espnTeam.displayName,
      emoji: selectedLeague.emoji,
      accent,
      sport: selectedLeague.sport,
      league: selectedLeague.league,
      team: espnTeam.abbreviation.toLowerCase(),
    };
    onUpdateConfig({ ...config, teams: [...teams, newTeam], showAdd: false });
    setSelectedLeague(null);
    setLeagueTeams([]);
  };

  const removeTeam = (key: string) => {
    onUpdateConfig({ ...config, teams: teams.filter((t) => t.key !== key) });
  };

  const closeAdd = () => {
    onUpdateConfig({ ...config, showAdd: false });
    setSelectedLeague(null);
    setLeagueTeams([]);
  };

  // Teams grouped under league headings, in NFL / NBA / MLB / NHL order.
  // Leagues with a game in progress move to the top, and live teams lead
  // their group; otherwise teams keep the order they were added in.
  const collapsedLeagues: string[] = config.collapsedLeagues || [];
  const toggleLeague = (league: string) =>
    onUpdateConfig({
      ...config,
      collapsedLeagues: collapsedLeagues.includes(league)
        ? collapsedLeagues.filter((l) => l !== league)
        : [...collapsedLeagues, league],
    });
  const groups = LEAGUES
    .map((lg, order) => {
      const inLeague = results.filter((r) => r.league === lg.league);
      const sorted = [...inLeague.filter((r) => r.isLive), ...inLeague.filter((r) => !r.isLive)];
      return { ...lg, order, teams: sorted, hasLive: sorted.some((r) => r.isLive) };
    })
    .filter((g) => g.teams.length > 0)
    .sort((a, b) => (a.hasLive === b.hasLive ? a.order - b.order : a.hasLive ? -1 : 1));

  return (
    <div className="flex flex-col gap-2">
      {config.showAdd && (
        <div className="p-3 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900 dark:text-white">
              {selectedLeague && (
                <button onClick={() => { setSelectedLeague(null); setLeagueTeams([]); }} className="p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded transition-colors duration-150">
                  <ArrowLeft size={14} />
                </button>
              )}
              {selectedLeague ? `Add a ${selectedLeague.label} team` : 'Add a team'}
            </div>
            <button onClick={closeAdd} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded transition-colors duration-150">
              <X size={14} />
            </button>
          </div>

          {!selectedLeague && (
            <div className="grid grid-cols-2 gap-2">
              {LEAGUES.map((lg) => (
                <button
                  key={lg.league}
                  onClick={() => pickLeague(lg)}
                  className="flex items-center justify-center gap-2 px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm font-semibold text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors duration-150"
                >
                  <span>{lg.emoji}</span> {lg.label}
                </button>
              ))}
            </div>
          )}

          {selectedLeague && loadingLeagueTeams && (
            <div className="flex items-center justify-center py-4">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-indigo-500"></div>
            </div>
          )}

          {selectedLeague && leagueTeamsError && (
            <div className="text-xs text-red-500 flex items-center gap-1 py-2">
              <AlertCircle size={12} /> {leagueTeamsError}
            </div>
          )}

          {selectedLeague && !loadingLeagueTeams && !leagueTeamsError && (
            <div className="max-h-48 overflow-y-auto flex flex-col gap-1">
              {leagueTeams.map((t) => {
                const already = teams.some((existing) => existing.key === `${selectedLeague.league}-${t.abbreviation.toLowerCase()}`);
                return (
                  <button
                    key={t.id}
                    onClick={() => addTeam(t)}
                    disabled={already}
                    className={`text-left px-2.5 py-1.5 rounded-lg text-sm transition-colors duration-150 ${
                      already
                        ? 'text-zinc-400 dark:text-zinc-500 cursor-not-allowed'
                        : 'text-zinc-900 dark:text-white bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-indigo-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {t.displayName} {already && '(added)'}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {groups.map((g) => {
        const collapsed = collapsedLeagues.includes(g.league);
        const liveCount = g.teams.filter((t) => t.isLive).length;
        return (
          <div key={g.league} className="flex flex-col gap-1.5">
            <button
              onClick={() => toggleLeague(g.league)}
              className="flex items-center gap-1.5 px-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors duration-150"
              title={collapsed ? 'Show teams' : 'Hide teams'}
            >
              {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              <span>{g.emoji} {g.label}</span>
              <span className="font-normal normal-case tracking-normal">· {g.teams.length}</span>
              {liveCount > 0 && (
                <span className="ml-1 px-1.5 py-px rounded-full bg-red-500 text-white text-[10px] font-bold normal-case tracking-normal">
                  {liveCount} live
                </span>
              )}
            </button>
            {!collapsed && g.teams.map((r) => (
        <div key={r.key} className={`group surface-card p-2.5 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl border-l-4 ${r.accent} transition-colors duration-150`}>
          <div className="flex justify-between items-center gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-lg flex-shrink-0">{r.emoji}</span>
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="font-bold text-sm text-zinc-900 dark:text-white">{r.name}</span>
                  {r.record && <span className="text-xs text-zinc-500 dark:text-zinc-400">{r.record}</span>}
                </div>
                {r.status === 'loading' && (
                  <div className="text-xs text-zinc-400 dark:text-zinc-500">Loading...</div>
                )}
                {r.status === 'error' && (
                  <div className="text-xs text-red-500 flex items-center gap-1">
                    <AlertCircle size={11} /> Unavailable
                  </div>
                )}
                {r.status === 'ok' && (
                  <>
                    <div className="text-xs text-zinc-700 dark:text-zinc-300 truncate">{r.line}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">{r.detail}</div>
                    {r.nextGame && (
                      <div className="text-xs text-indigo-500 dark:text-indigo-400 truncate">{r.nextGame}</div>
                    )}
                  </>
                )}
              </div>
            </div>
            <button
              onClick={() => removeTeam(r.key)}
              title="Remove team"
              className="flex-shrink-0 p-1 rounded-lg text-zinc-400 opacity-0 group-hover:opacity-100 hover:bg-red-100 hover:text-red-500 dark:hover:bg-red-900/40 dark:hover:text-red-400 transition-colors duration-150"
            >
              <Trash2 size={13} />
            </button>
          </div>
          <button
            onClick={() => toggleHistory(r.key)}
            aria-expanded={openHistory.includes(r.key)}
            className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors duration-150"
          >
            {openHistory.includes(r.key) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            Season results
          </button>
          {openHistory.includes(r.key) && <TeamHistory sport={r.sport} league={r.league} team={r.team} />}
        </div>
      ))}
          </div>
        );
      })}

      {results.length === 0 && (
        <div className="text-center text-zinc-500 dark:text-zinc-400 text-sm py-4">
          No teams added yet
        </div>
      )}
    </div>
  );
}
