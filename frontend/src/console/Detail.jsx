import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ProgressButton, Magnetic, creep, EASE_OUT } from './motion.jsx';
import BackButton from '../components/BackButton.jsx';
import { Status, TruckImage, Zones, HistoryChart } from './Parts.jsx';
import { etaText, fmtT, oneProbe, sensorState } from '../lib/fleet.js';

const inr = (n) => (Number.isFinite(+n) ? '₹' + Math.round(+n).toLocaleString('en-IN') : '—');

// A native dialog keeps the keyboard inside and closes on Escape.
function Popup({ label, onClose, children }) {
  const dlg = useRef(null);
  useEffect(() => { const d = dlg.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={dlg} className="truck-pop" aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === dlg.current) onClose(); }}>{children}</dialog>
  );
}

// Everything about one truck: a side panel next to a list, or (`popup`) a large window over the live map.
export default function Detail({ v, popup = false, onClose, onLocate, onEdit, onTrip, onWifi }) {
  const [ai, setAi] = useState(null);
  useEffect(() => { setAi(null); }, [v?.vehicle_id]);
  useEffect(() => {
    if (popup) return undefined;
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose, popup]);
  if (!v) return null;
  const diagnose = async (setPct) => {
    const stop = creep(setPct, 5000);
    try {
      const r = await fetch('/api/ai/diagnose', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vehicle_id: v.vehicle_id }) });
      if (!r.ok) throw new Error('advisory failed');
      const j = await r.json(); setAi(j.advisory || 'No advisory returned.');
    } finally { stop(); }
  };
  const lack = sensorState(v), blank = v.data_source === 'none';
  const has = (x, text) => (x == null ? 'No sensor' : text(+x));
  const real = v.data_source !== 'simulated';
  const specs = [
    ...(v.trip_id ? [['Product', v.product], ['Load', `${(v.cargo_load_kg || 0).toLocaleString('en-IN')} kg`], ['Cargo value', inr(v.cargo_val_inr)]] : []),
    ...(blank ? [] : [['Humidity', has(v.humidity, (x) => `${x.toFixed(0)}%`)], ...(v.thermal_gradient == null ? [] : [['Gradient', `${(+v.thermal_gradient).toFixed(1)}°C`]]),
      ['Battery', has(v.battery_percent, (x) => `${Math.round(x)}%`)], ['Speed', has(v.speed_kmh, (x) => `${Math.round(x)} km/h`)]]),
    ...(v.trip_id && v.eta != null ? [['ETA', v.eta]] : []), ['Sensor', v.sensor_id || 'None'],
    ...(blank ? [] : [...(real ? [['Location', v.gps_seen ? 'From GPS' : 'No sensor']] : []), ['Data', { sensor: 'Live sensor', offline: 'Last reading' }[v.data_source] || 'Simulated']]),
  ];
  const head = (
    <div className="d-head">
      <div className="d-nav"><BackButton onClick={onClose} /><Magnetic strength={0.3}><button type="button" className="x" onClick={onClose} aria-label="Close details">×</button></Magnetic></div>
      <div className="d-id"><span className="kicker">{v.status_label}</span><h2>{v.name}</h2><span className="plate lg">{v.vehicle_id}</span></div>
    </div>
  );
  const hero = <div className="d-hero"><TruckImage v={v} className="hero" /><Status v={v} /></div>;
  const readings = <>
    {lack && <div className="d-lack"><b>{lack.title}</b><p>{lack.text}</p>{lack.action && <button type="button" className="pill go" onClick={onEdit}>{lack.action}</button>}</div>}
    {!blank && <div className="d-big">
      <div><span className="kicker">{oneProbe(v) ? 'Temperature' : 'Average'}</span><b>{fmtT(v.temp_avg)}<small>C</small></b></div>
      <div><span className="kicker">Door</span>{v.door_status == null ? <em>No sensor</em> : <b className={v.door_status === 'Open' ? 'bad' : ''}>{v.door_status}</b>}</div>
      {v.progress != null && <div><span className="kicker">Route</span><b>{v.trip_id ? <>{Math.round(v.progress * 100)}<small>%</small></> : '—'}</b></div>}
    </div>}
    <Zones v={v} labels />
  </>;
  const actions = (
    <div className="d-actions">
      {!v.trip_id && <button className="pill go" onClick={onTrip}>Start trip</button>}
      <a className={v.trip_id ? 'pill go' : 'pill'} href={`/explorer?v=${encodeURIComponent(v.vehicle_id)}`}>Enter truck in 3D</a>
      {!lack && <ProgressButton className="pill" done="Ready" run={diagnose}>AI diagnosis</ProgressButton>}
      {real && v.sensor_id && <button className="pill" onClick={onWifi}>Change Wi-Fi</button>}
      <button className="pill" onClick={onEdit}>Edit truck</button>
      {v.trip_id && <button className="pill" onClick={onTrip}>Edit trip</button>}
      {v.gps_lat != null && <button className="pill" onClick={onLocate}>Show on map</button>}
      {v.driver_phone && <a className="pill" href={`tel:${v.driver_phone.replace(/\s/g, '')}`}>Call {v.driver.split(' ').slice(-1)[0]}</a>}
    </div>
  );
  const advice = ai && <motion.div className="ai" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE_OUT }}><span className="kicker">AI advisory</span>{ai.split('\n').map((l, i) => <p key={i}>{l}</p>)}</motion.div>;
  const history = (v.sensor_id || !real) && <HistoryChart vid={v.vehicle_id} />;
  const facts = <dl className="specs">{specs.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}</dl>;
  const route = <div className="d-route"><span className="kicker">Trip</span><p>{v.trip_id ? v.route_name : `No trip. ${etaText(v)}.`}</p>{v.trip_id && <><span className="kicker">Driver</span><p>{v.driver} · <span className="mono">{v.driver_phone}</span></p></>}</div>;

  if (popup) {
    return (
      <Popup label={`${v.vehicle_id} details`} onClose={onClose}>
        {head}
        <div className="tp-body"><div>{hero}{actions}{!blank && route}</div><div><div className="tp-read">{readings}</div>{advice}{history}{blank && route}{facts}</div></div>
      </Popup>
    );
  }
  return (
    <motion.aside className="detail" aria-label={`${v.vehicle_id} details`} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40, transition: { duration: 0.2, ease: 'easeIn' } }} transition={{ duration: 0.32, ease: EASE_OUT }}>
      {head}{hero}{readings}{actions}{advice}{history}{facts}{route}
    </motion.aside>
  );
}
