import React, { useState, useEffect } from 'react';

// US regular session: Mon–Fri 9:30am–4:00pm America/New_York. The 4:00 minute
// is included so one tick lands after the bell and picks up the closing price.
// (Market holidays aren't handled — those days just poll like a normal weekday.)
function isMarketOpen(now: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  if (get('weekday') === 'Sat' || get('weekday') === 'Sun') return false;
  const mins = Number(get('hour')) * 60 + Number(get('minute'));
  return mins >= 9 * 60 + 30 && mins <= 16 * 60;
}
import { AlertCircle, Trash2, TrendingUp, TrendingDown, Check, X } from 'lucide-react';
import StockDetailModal from './StockDetailModal';

interface WatchlistProps {
  id: string;
  config: Record<string, any>;
  onUpdateConfig: (config: Record<string, any>) => void;
  isEditing: boolean;
}

interface Ticker {
  symbol: string;
}

interface Quote {
  price: number;
  change: number;
  percentChange: number;
  status: 'loading' | 'ok' | 'error';
}

const DEFAULT_TICKERS: Ticker[] = [
  { symbol: 'AAPL' },
  { symbol: 'MSFT' },
];

export default function Watchlist({ config, onUpdateConfig }: WatchlistProps) {
  const tickers: Ticker[] = config.tickers ?? DEFAULT_TICKERS;
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [newSymbol, setNewSymbol] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  const tickersKey = tickers.map((t) => t.symbol).join(',');

  useEffect(() => {
    let cancelled = false;

    setQuotes((prev) => {
      const next: Record<string, Quote> = {};
      tickers.forEach((t) => { next[t.symbol] = prev[t.symbol] ?? { price: 0, change: 0, percentChange: 0, status: 'loading' }; });
      return next;
    });

    const fetchQuote = async (symbol: string) => {
      try {
        const res = await fetch(`/api/finnhub?endpoint=quote&symbol=${encodeURIComponent(symbol)}`);
        if (!res.ok) throw new Error('failed');
        const data = await res.json();
        // Finnhub returns c:0 for a symbol it doesn't recognize, rather
        // than an HTTP error — treat that as invalid too.
        if (!data || data.c === 0) throw new Error('no data');
        if (!cancelled) {
          setQuotes((prev) => ({
            ...prev,
            [symbol]: { price: data.c, change: data.d, percentChange: data.dp, status: 'ok' },
          }));
        }
      } catch {
        if (!cancelled) {
          setQuotes((prev) => ({ ...prev, [symbol]: { price: 0, change: 0, percentChange: 0, status: 'error' } }));
        }
      }
    };

    tickers.forEach((t) => fetchQuote(t.symbol));
    // Stock prices move much faster than weather/sports — 60s poll, well
    // within Finnhub's free-tier 60 calls/minute even with a dozen tickers.
    // Only poll while the tab is visible and the US market is open; the
    // fetch above still runs on load so the last close shows after hours.
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && isMarketOpen()) tickers.forEach((t) => fetchQuote(t.symbol));
    }, 60000);
    return () => { cancelled = true; clearInterval(interval); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickersKey]);

  const addTicker = () => {
    const symbol = newSymbol.trim().toUpperCase();
    if (!symbol) return;
    if (tickers.some((t) => t.symbol === symbol)) {
      setAddError('Already on your watchlist');
      return;
    }
    onUpdateConfig({ ...config, tickers: [...tickers, { symbol }], showAdd: false });
    setNewSymbol('');
    setAddError(null);
  };

  const removeTicker = (symbol: string) => {
    onUpdateConfig({ ...config, tickers: tickers.filter((t) => t.symbol !== symbol) });
  };


  return (
    <div className="flex flex-col gap-2">
      {config.showAdd && (
        <div className="flex flex-col gap-1.5 p-2 bg-zinc-50 dark:bg-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-700">
          {addError && <p className="text-xs text-red-500">{addError}</p>}
          <input
            type="text"
            placeholder="Ticker symbol (e.g. AAPL)"
            value={newSymbol}
            onChange={(e) => setNewSymbol(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addTicker()}
            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
            autoFocus
          />
          <div className="flex gap-2">
            <button onClick={addTicker} className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1">
              <Check size={14} /> Add
            </button>
            <button
              onClick={() => { onUpdateConfig({ ...config, showAdd: false }); setNewSymbol(''); setAddError(null); }}
              className="flex-1 py-1.5 bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"
            >
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      {tickers.map((t) => {
        const q = quotes[t.symbol];
        const isUp = q && q.change >= 0;
        const isSelected = selectedSymbol === t.symbol;
        return (
          <React.Fragment key={t.symbol}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setSelectedSymbol(isSelected ? null : t.symbol)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedSymbol(isSelected ? null : t.symbol); } }}
              title={`View ${t.symbol} chart`}
              className={`group surface-card flex items-center justify-between px-3 py-2.5 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                isSelected ? 'rounded-t-xl' : 'rounded-xl'
              }`}
            >
              <span className="font-bold text-sm text-zinc-900 dark:text-white">{t.symbol}</span>

              {/* Everything right of the symbol is one flex group so
                  justify-between has exactly two children (symbol, this
                  group) and pushes the group flush right — three separate
                  top-level children here previously left the price block
                  stranded in the middle of the row instead of at the edge. */}
              <div className="flex items-center gap-3">
                {q?.status === 'loading' && <span className="text-xs text-zinc-400">Loading…</span>}
                {q?.status === 'error' && (
                  <span className="text-xs text-red-500 flex items-center gap-1"><AlertCircle size={12} /> Unavailable</span>
                )}
                {q?.status === 'ok' && (
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-white">${q.price.toFixed(2)}</span>
                    {/* Color plus icon plus explicit sign — not color alone, same
                        principle used for colorblind-safe cues elsewhere in this app. */}
                    <span className={`flex items-center gap-0.5 text-xs font-semibold ${isUp ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {isUp ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                      {isUp ? '+' : ''}{q.change.toFixed(2)} ({isUp ? '+' : ''}{q.percentChange.toFixed(2)}%)
                    </span>
                  </div>
                )}

                <button
                  onClick={(e) => { e.stopPropagation(); removeTicker(t.symbol); }}
                  className="p-1 rounded-lg text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors duration-150"
                  title="Remove"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {isSelected && (
              <StockDetailModal symbol={t.symbol} onClose={() => setSelectedSymbol(null)} />
            )}
          </React.Fragment>
        );
      })}

      {tickers.length === 0 && (
        <div className="text-center text-zinc-400 dark:text-zinc-500 text-sm py-6">No tickers yet — add one above.</div>
      )}
    </div>
  );
}
