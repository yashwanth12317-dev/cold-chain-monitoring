import { useEffect, useRef, useState } from 'react';

// Polls the live fleet state. Redirects to sign-in when the session has ended.
export function useFleet(ms = 3000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const t = useRef();
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch('/api/fleet/state', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
        if (r.status === 401) { window.location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search)); return; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`); // 502/503 while the server wakes up
        const j = await r.json();
        if (alive) { setData(j); setError(''); }
      } catch (e) { if (alive) setError('Connection lost — retrying'); }
      if (alive) t.current = setTimeout(load, ms);
    };
    load();
    return () => { alive = false; clearTimeout(t.current); };
  }, [ms]);
  return { data, error, setData };
}

export const levelOf = (v) => (v?.alert_level === 'Critical' ? 'crit' : v?.alert_level === 'Warning' ? 'warn' : 'ok');
export const LEVEL_TEXT = { ok: 'Nominal', warn: 'Warning', crit: 'Critical' };
export const fmtT = (t) => (Number.isFinite(+t) ? `${(+t).toFixed(1)}°` : '—');
export const truckImg = (vid) => `/static/app/trucks/${vid}.png`;
