import { useCallback, useEffect, useRef, useState } from 'react';

const get = async (url) => {
  const r = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  if (r.status === 401) { window.location.assign('/login?next=' + encodeURIComponent(location.pathname)); return null; }
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.json();
};

// Loads `url` now and every `ms`. Keeps the last good answer when the connection drops.
export function usePolled(url, ms) {
  const [state, setState] = useState({ url: null, data: null, error: false });
  const timer = useRef(), reload = useRef(() => {});
  const refresh = useCallback(() => reload.current(), []); // show a saved change right away
  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const data = await get(url);
        if (alive && data) setState({ url, data, error: false });
      } catch (e) { if (alive) setState((s) => ({ ...s, error: true })); }
      if (alive) timer.current = setTimeout(load, ms);
    };
    reload.current = () => { clearTimeout(timer.current); return load(); };
    load();
    return () => { alive = false; clearTimeout(timer.current); };
  }, [url, ms]);
  return { data: state.url === url ? state.data : null, error: state.error, refresh };
}

export const RANK = { crit: 0, warn: 1, ok: 2, none: 3 };
export const LEVEL = { ok: 'In range', warn: 'Warning', crit: 'Critical', none: 'No sensor' };
export const LEVEL_HEX = { ok: '#30D158', warn: '#FF9F0A', crit: '#FF3B30', none: '#9A9A94' };
export const deg = (t) => (t == null ? 'No sensor' : `${(+t).toFixed(1).replace('-', '−')}°`);
const whole = (t) => `${Math.round(t)}°`.replace('-', '−');
export const rangeText = (r) => (r.kind === 'frozen' || r.kind === 'blast' ? `Keep below ${whole(r.max)}` : `Keep ${whole(r.min)} to ${whole(r.max)}`);
export const problem = (r) => `${r.off_by.toFixed(1)}° too ${r.temp > r.max ? 'warm' : 'cold'}${r.door_open ? ', door open' : ''}`;
export const worstRoom = (w) => [...w.rooms].sort((a, b) => RANK[a.level] - RANK[b.level] || b.off_by - a.off_by)[0];
