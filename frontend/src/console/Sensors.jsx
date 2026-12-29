import { useCallback, useEffect, useState } from 'react';
import { send } from '../forms/Sheet.jsx';
import { ago, fmtT, isLive } from '../lib/fleet.js';

// Every sensor that has written to the database, and the truck each one is in. A new one shows up by itself.
export default function Sensors({ trucks, onSaved, onWifi }) {
  const [list, setList] = useState(null);
  const [wifi, setWifi] = useState({});        // sensor -> { online, ssid }, for boards linked to the website
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);   // { id, message }
  const load = useCallback(() => send('GET', '/api/sensors').then((j) => setList(j.sensors)).then(() => send('GET', '/api/sensors/wifi')).then((j) => setWifi(j.wifi)).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  const byName = [...trucks].sort((a, b) => a.name.localeCompare(b.name));
  // A built-in truck's own plate counts as its sensor ID; it is only a real sensor once it has reported.
  const shown = (list || []).filter((s) => s.seconds_ago != null || s.id !== s.vehicle_id);
  const choose = async (s, vid) => {
    setBusy(s.id); setError(null);
    try { await send('PUT', `/api/sensors/${encodeURIComponent(s.id)}`, { vehicle_id: vid }); onSaved(); } catch (e) { setError({ id: s.id, message: e.message }); }
    await load(); setBusy('');
  };
  if (!list) return null;
  return (
    <section className="sens" aria-labelledby="sens-h">
      <div className="sens-head"><h2 id="sens-h">Sensors</h2><a className="pill" href="/connect">Connect a device</a></div>
      {!shown.length && <p>No sensor has sent a reading yet. Switch one on and it appears here by itself.</p>}
      <ul>
        {shown.map((s) => {
          const live = isLive(s);
          return (
            <li key={s.id}>
              <div className="sens-id"><b className="mono">{s.id}</b><span className={`st ${live ? 'ok' : 'none'}`}><i />{live ? 'Live' : s.seconds_ago == null ? 'Waiting' : 'Offline'}</span></div>
              <div className="sens-read"><b>{fmtT(s.temp)}{s.temp != null && 'C'}</b><span>{s.seconds_ago == null ? 'No reading yet' : `Last reading ${ago(s.seconds_ago)}`}</span></div>
              <label><span>Truck</span>
                <select value={s.vehicle_id || ''} disabled={busy === s.id} onChange={(e) => choose(s, e.target.value)} aria-label={`Truck for sensor ${s.id}`}>
                  <option value="">Not in a truck</option>
                  {byName.map((v) => <option key={v.vehicle_id} value={v.vehicle_id}>{v.name} ({v.vehicle_id})</option>)}
                </select>
              </label>
              <div className="sens-wifi"><span>Wi-Fi</span><b>{wifi[s.id]?.online ? wifi[s.id].ssid : wifi[s.id] ? 'Offline' : 'Not linked yet'}</b><button type="button" className="pill go" onClick={() => onWifi(s.id)} aria-label={`Change Wi-Fi of ${s.id}`}>Change Wi-Fi</button></div>
              {error?.id === s.id && <p role="alert">{error.message}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
