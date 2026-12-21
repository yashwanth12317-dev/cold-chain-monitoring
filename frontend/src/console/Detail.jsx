import { useEffect, useState } from 'react';
import { Status, TruckImage, Zones, HistoryChart } from './Parts.jsx';
import { fmtT } from '../lib/fleet.js';

const inr = (n) => (Number.isFinite(+n) ? '₹' + Math.round(+n).toLocaleString('en-IN') : '—');

export default function Detail({ v, onClose }) {
  const [ai, setAi] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setAi(null); }, [v?.vehicle_id]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  if (!v) return null;
  const diagnose = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/ai/diagnose', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vehicle_id: v.vehicle_id }) });
      const j = await r.json().catch(() => ({}));
      setAi(j.advisory || (r.status === 401 ? 'Session ended. Sign in again.' : `Advisory failed (HTTP ${r.status}).`));
    } catch (e) { setAi('Could not reach the advisory service.'); }
    setBusy(false);
  };
  const specs = [
    ['Product', v.product], ['Load', `${(v.cargo_load_kg || 0).toLocaleString('en-IN')} kg`], ['Cargo value', inr(v.cargo_val_inr)],
    ['Humidity', `${(+v.humidity).toFixed(0)}%`], ['Gradient', `${(+v.thermal_gradient).toFixed(1)}°C`], ['Battery', `${Math.round(v.battery_percent)}%`],
    ['Speed', `${Math.round(v.speed_kmh)} km/h`], ['ETA', v.eta], ['Data', v.data_source === 'simulated' ? 'Simulated' : 'ESP32 live'],
  ];
  return (
    <aside className="detail" aria-label={`${v.vehicle_id} details`}>
      <div className="d-head">
        <div><span className="kicker">{v.status_label}</span><h2>{v.name}</h2><span className="plate lg">{v.vehicle_id}</span></div>
        <button className="x" onClick={onClose} aria-label="Close details">×</button>
      </div>
      <div className="d-hero"><TruckImage vid={v.vehicle_id} className="hero" /><Status v={v} /></div>
      <div className="d-big">
        <div><span className="kicker">Average</span><b>{fmtT(v.temp_avg)}<small>C</small></b></div>
        <div><span className="kicker">Door</span><b className={v.door_status === 'Open' ? 'bad' : ''}>{v.door_status}</b></div>
        <div><span className="kicker">Route</span><b>{Math.round((v.progress || 0) * 100)}<small>%</small></b></div>
      </div>
      <Zones v={v} labels />
      <div className="d-actions">
        <a className="pill dark" href={`/explorer?v=${encodeURIComponent(v.vehicle_id)}`}>Enter truck in 3D</a>
        <button className="pill" onClick={diagnose} disabled={busy}>{busy ? 'Analysing…' : 'AI diagnosis'}</button>
        {v.driver_phone && <a className="pill" href={`tel:${v.driver_phone.replace(/\s/g, '')}`}>Call {v.driver.split(' ').slice(-1)[0]}</a>}
      </div>
      {ai && <div className="ai"><span className="kicker">AI advisory</span>{ai.split('\n').map((l, i) => <p key={i}>{l}</p>)}</div>}
      <HistoryChart vid={v.vehicle_id} />
      <dl className="specs">{specs.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}</dl>
      <div className="d-route"><span className="kicker">Route</span><p>{v.route_name}</p><span className="kicker">Driver</span><p>{v.driver} · <span className="mono">{v.driver_phone}</span></p></div>
    </aside>
  );
}
