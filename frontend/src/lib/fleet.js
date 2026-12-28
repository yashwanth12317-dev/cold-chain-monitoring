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

export const levelOf = (v) => (v?.alert_level === 'Critical' ? 'crit' : v?.alert_level === 'Warning' ? 'warn' : v?.alert_level === 'No Data' ? 'none' : 'ok');
export const LEVEL_TEXT = { ok: 'Nominal', warn: 'Warning', crit: 'Critical' };
// Only the owner's demo fleet has made-up readings. For everyone else a value stays null until a real sensor sends it.
export const ago = (s) => (s < 10 ? 'just now' : s < 90 ? `${s} seconds ago` : s < 5400 ? `${Math.round(s / 60)} minutes ago` : `${Math.round(s / 3600)} hours ago`);
export const isLive = (s) => s.seconds_ago != null && s.seconds_ago < 30; // SENSOR_TIMEOUT_SEC in app.py
export function sensorState(v) {
  if (v.data_source === 'simulated') return null;
  if (!v.sensor_id) return { chip: 'No sensor', title: 'Sensor not installed', text: 'This truck has no sensor yet, so there are no readings to show.', action: 'Choose a sensor' };
  if (v.data_source === 'none') return { chip: 'Waiting', title: 'Waiting for the sensor', text: `No reading from ${v.sensor_id} yet. Switch the sensor on and check that it has signal.`, action: 'Change sensor' };
  if (v.data_source === 'offline') return { chip: 'Offline', title: 'Sensor is offline', text: `The last reading came ${ago(Math.max(0, Math.round(Date.now() / 1000 - v.sensor_last_seen)))}. Any values below are from then.` };
  return v.temp_avg == null ? { chip: 'No temperature', title: 'No temperature sensor', text: `${v.sensor_id} is sending, but it sends no temperature.` } : null;
}
export const oneProbe = (v) => v.temp_front == null && v.temp_rear == null && v.temp_mid != null;
// First and last town of a trip, from its route text ("Salem -> Attur -> Kallakurichi (SH-79)").
export const tripTowns = (v) => { const p = (v.route_name || '').replace(/\(.*\)/, '').split('->').map((s) => s.trim()); return [p[0], p[p.length - 1]]; };
export const etaText = (v) => (!v.trip_id ? v.route_name : v.eta == null ? v.status_label : v.eta === 'Arrived' ? 'Arrived' : `ETA ${v.eta}`);
// How warm and how cold this truck's cargo may get. `min` is null when it can't be too cold. Same rules as alerts.py.
export const limitsOf = (v) => ({ min: v?.temp_min ?? null, max: v?.temp_max ?? -18 });
export const deg0 = (t) => `${String(+t).replace('-', '−')}°`;
export const limitText = ({ min, max }) => (min == null ? `${deg0(max)} or colder` : `${deg0(min)} to ${deg0(max)}`);
export function zoneLevel(t, { min, max }) {
  if (t == null || !Number.isFinite(+t)) return 'none';
  const out = Math.max(+t - max, min == null ? 0 : min - t);
  return out <= 0 ? 'ok' : out <= 3 ? 'warn' : 'crit';
}
// Every time on screen is India time, whatever the device is set to.
export const IST = 'Asia/Kolkata';
export const shortTime = (t) => (/^\d{4}-/.test(t || '') ? new Date(t).toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit' }) : t);
export const nowText = () => new Date().toLocaleString('en-GB', { timeZone: IST, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const fmtT = (t) => (t != null && Number.isFinite(+t) ? `${(+t).toFixed(1)}°` : '—');
// The truck pictures differ only in stripe colour, so any truck uses the picture with its own colour.
// The server accepts exactly these (COLOURS in entries.py).
export const TRUCK_COLOURS = [
  { hex: '#3b82f6', name: 'Blue', pic: 'TN-38-CC-181' }, { hex: '#1e3a8a', name: 'Navy', pic: 'navy' },
  { hex: '#38bdf8', name: 'Sky blue', pic: 'sky' }, { hex: '#14b8a6', name: 'Teal', pic: 'TN-39-CC-735' },
  { hex: '#10b981', name: 'Green', pic: 'TN-43-CC-309' }, { hex: '#84cc16', name: 'Lime', pic: 'lime' },
  { hex: '#facc15', name: 'Yellow', pic: 'yellow' }, { hex: '#f59e0b', name: 'Amber', pic: 'TN-41-CC-276' },
  { hex: '#f97316', name: 'Orange', pic: 'TN-28-CC-890' }, { hex: '#dc2626', name: 'Red', pic: 'red' },
  { hex: '#7f1d1d', name: 'Maroon', pic: 'maroon' }, { hex: '#ec4899', name: 'Pink', pic: 'TN-33-CC-618' },
  { hex: '#8b5cf6', name: 'Violet', pic: 'TN-38-CC-512' }, { hex: '#6366f1', name: 'Indigo', pic: 'TN-33-CC-204' },
  { hex: '#92561f', name: 'Brown', pic: 'brown' }, { hex: '#27272a', name: 'Black', pic: 'black' },
];
export const truckImg = (v) => `/static/app/trucks/${(TRUCK_COLOURS.find((c) => c.hex === v.route_color) || TRUCK_COLOURS[0]).pic}.webp`;
