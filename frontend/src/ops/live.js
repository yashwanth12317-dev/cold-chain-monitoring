import { useCallback, useEffect, useRef, useState } from 'react';

const TIMEOUT = 12000;     // a slow answer becomes an error with a Retry button, never an endless wait
const cache = new Map();   // last good answer per address, so going back to a page shows it at once

async function get(url) {
  const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'X-Live': '1' }, signal: AbortSignal.timeout(TIMEOUT) });
  if (r.status === 401) { location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search)); throw new Error('signed out'); }
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return r.json();
}

// Loads `url` now and again every `ms`. Returns { data, at, error, busy, reload }.
export function useLive(url, ms) {
  const [state, setState] = useState({ url, error: false, busy: true });
  const again = useRef(() => {});
  const reload = useCallback(() => again.current(), []);
  useEffect(() => {
    let alive = true, timer, turn = 0;
    const load = async () => {
      const mine = ++turn;
      clearTimeout(timer);
      setState((s) => ({ url, error: s.url === url && s.error, busy: true }));
      let error = false;
      try {
        const data = await get(url);
        if (mine === turn) cache.set(url, { data, at: Date.now() });
      } catch (e) { error = true; }
      if (!alive || mine !== turn) return;
      setState({ url, error, busy: false });
      timer = setTimeout(load, ms);
    };
    again.current = load;
    load();
    window.addEventListener('fg-refresh', load);
    return () => { alive = false; clearTimeout(timer); window.removeEventListener('fg-refresh', load); };
  }, [url, ms]);
  const hit = cache.get(url);
  const own = state.url === url;
  return { data: hit?.data || null, at: hit?.at, error: own && state.error, busy: !own || state.busy, reload };
}

export const FLEET = '/api/fleet/state?history=0';
export const useFleet = () => useLive(FLEET, 3000);
export const useWarehouses = () => useLive('/api/warehouse/state', 5000);
