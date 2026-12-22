import { useCallback, useEffect, useRef, useState } from 'react';

// Polls the live fleet state. Redirects to sign-in when the session has ended.
export function useFleet(ms = 3000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const t = useRef(), reload = useRef(() => {});
  const refresh = useCallback(() => reload.current(), []); // show a saved change right away
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch('/api/fleet/state', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
        if (r.status === 401) { window.location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search)); return; }
        const j = await r.json();
        if (alive) { setData(j); setError(''); }
      } catch (e) { if (alive) setError('Connection lost — retrying'); }
      if (alive) t.current = setTimeout(load, ms);
    };
    reload.current = () => { clearTimeout(t.current); load(); };
    load();
    return () => { alive = false; clearTimeout(t.current); };
  }, [ms]);
  return { data, error, setData, refresh };
}

export const levelOf = (v) => (v?.alert_level === 'Critical' ? 'crit' : v?.alert_level === 'Warning' ? 'warn' : 'ok');
export const LEVEL_TEXT = { ok: 'Nominal', warn: 'Warning', crit: 'Critical' };
// First and last town of a trip, from its route text ("Salem -> Attur -> Kallakurichi (SH-79)").
export const tripTowns = (v) => { const p = (v.route_name || '').replace(/\(.*\)/, '').split('->').map((s) => s.trim()); return [p[0], p[p.length - 1]]; };
export const etaText = (v) => (!v.trip_id ? v.route_name : v.eta === 'Arrived' ? 'Arrived' : `ETA ${v.eta}`);
export const fmtT = (t) => (Number.isFinite(+t) ? `${(+t).toFixed(1)}°` : '—');
// The truck pictures differ only in stripe colour, so any truck uses the picture with its own colour.
export const TRUCK_COLOURS = [
  { hex: '#3b82f6', name: 'Blue', pic: 'TN-38-CC-181' }, { hex: '#10b981', name: 'Green', pic: 'TN-43-CC-309' },
  { hex: '#14b8a6', name: 'Teal', pic: 'TN-39-CC-735' }, { hex: '#6366f1', name: 'Indigo', pic: 'TN-33-CC-204' },
  { hex: '#8b5cf6', name: 'Violet', pic: 'TN-38-CC-512' }, { hex: '#ec4899', name: 'Pink', pic: 'TN-33-CC-618' },
  { hex: '#f97316', name: 'Orange', pic: 'TN-28-CC-890' }, { hex: '#f59e0b', name: 'Amber', pic: 'TN-41-CC-276' },
];
export const truckImg = (v) => `/static/app/trucks/${(TRUCK_COLOURS.find((c) => c.hex === v.route_color) || TRUCK_COLOURS[0]).pic}.webp`;
