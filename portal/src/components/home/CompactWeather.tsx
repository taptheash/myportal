import React, { useState, useEffect } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { weatherIcon, FALLBACK_LOCATION } from '../../lib/weatherIcons';
import { getWidgetConfig } from '../../lib/portalStorage';

// Home's restrained weather summary — current temp + condition + one-line
// high/low, nothing else. Reads the SAME `location` the Tools > Weather tab
// already has saved (via the shared `pw6` config under the 'weather' type),
// so setting a location once applies everywhere; it does not duplicate
// Weather.tsx's radar/hourly/5-day UI, only the current-conditions call.

interface CompactData {
  temp: number;
  high: number;
  low: number;
  main: string;
  locationName: string;
}


async function getCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Geolocation not supported')); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 15000, maximumAge: 5 * 60 * 1000 });
  });
}

export default function CompactWeather() {
  const [data, setData] = useState<CompactData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const location: string | undefined = getWidgetConfig('weather')?.location;

    const run = async () => {
      try {
        setLoading(true);
        let query: string;
        if (location) {
          const isZip = /^\d{5}$/.test(location.trim());
          query = `q=${encodeURIComponent(isZip ? `${location.trim()},US` : location.trim())}`;
        } else {
          try {
            const pos = await getCurrentPosition();
            query = `lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`;
          } catch {
            query = `lat=${FALLBACK_LOCATION.lat}&lon=${FALLBACK_LOCATION.lon}`;
          }
        }
        const [curRes, foreRes] = await Promise.all([
          fetch(`/api/weather?kind=weather&${query}`),
          fetch(`/api/weather?kind=forecast&${query}`),
        ]);
        if (curRes.status === 503) throw new Error('Weather not configured');
        if (!curRes.ok) throw new Error('Location not found');
        const cur = await curRes.json();

        let high = Math.round(cur.main.temp_max);
        let low = Math.round(cur.main.temp_min);
        if (foreRes.ok) {
          const fore = await foreRes.json();
          // Only the forecast slots that fall on TODAY in the city's own
          // timezone — same grouping the Weather tab's "Today" uses. The old
          // "next 8 slots (~24h)" window pulled tomorrow afternoon's high in
          // every evening, so Home could say H 61° while Weather said 42°.
          const tzOffsetMs = (fore.city?.timezone ?? 0) * 1000;
          const dayKey = (unix: number) => new Date(unix * 1000 + tzOffsetMs).toISOString().slice(0, 10);
          const todayKey = dayKey(Math.floor(Date.now() / 1000));
          const todayEntries = (fore.list || []).filter((e: any) => dayKey(e.dt) === todayKey);
          if (todayEntries.length) {
            const temps = [cur.main.temp, ...todayEntries.map((e: any) => e.main.temp_max)];
            const lows = [cur.main.temp, ...todayEntries.map((e: any) => e.main.temp_min)];
            high = Math.round(Math.max(...temps));
            low = Math.round(Math.min(...lows));
          }
        }

        setData({
          temp: Math.round(cur.main.temp),
          high,
          low,
          main: cur.weather?.[0]?.main || 'Clear',
          locationName: cur.name,
        });
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load weather');
      } finally {
        setLoading(false);
      }
    };

    run();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-3">
        <Loader2 size={16} className="animate-spin text-zinc-400" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex items-center gap-2 py-2 text-xs text-zinc-400 dark:text-zinc-500">
        <AlertCircle size={13} /> {error || 'Weather unavailable'}
      </div>
    );
  }

  const { Icon, color } = weatherIcon(data.main);
  // WeatherBug's pages are addressed by city-state-ZIP, which we don't have
  // for every location, so Boscawen gets its own page and anywhere else goes
  // to WeatherBug's home page (it finds your location itself).
  const weatherBug = /boscawen/i.test(data.locationName)
    ? 'https://www.weatherbug.com/weather-forecast/now/boscawen-nh-03303'
    : 'https://www.weatherbug.com/';

  return (
    <a href={weatherBug} target="_blank" rel="noopener noreferrer" title="Open WeatherBug"
      className="flex items-center justify-between gap-3 -m-1.5 p-1.5 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors duration-150">
      <div className="flex items-center gap-2.5">
        <Icon size={26} className={`${color} flex-shrink-0`} />
        <div className="leading-tight">
          <div className="text-2xl font-semibold text-zinc-900 dark:text-white tabular-nums">{data.temp}°</div>
          <div className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate max-w-[140px]">{data.locationName}</div>
        </div>
      </div>
      <div className="text-right text-xs text-zinc-500 dark:text-zinc-400 leading-tight">
        <div>H {data.high}°</div>
        <div>L {data.low}°</div>
      </div>
    </a>
  );
}
