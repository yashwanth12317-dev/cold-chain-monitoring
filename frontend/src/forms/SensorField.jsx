import { useEffect, useState } from 'react';
import { Field, send } from './Sheet.jsx';
import { ago, fmtT, isLive } from '../lib/fleet.js';

const TYPE = '__type';

// The secret that goes into the device next to its ID, so nobody else can send readings in its name.
function SensorKey({ id }) {
  const [key, setKey] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setKey(''); setCopied(false);
    let alive = true;     // wait until the ID is typed
    const t = setTimeout(() => send('GET', `/api/sensors/key?sensor_id=${encodeURIComponent(id)}`).then((j) => alive && setKey(j.key)).catch(() => {}), 400);
    return () => { alive = false; clearTimeout(t); };
  }, [id]);
  if (!key) return null;
  const copy = () => navigator.clipboard.writeText(key).then(() => setCopied(true)).catch(() => {});
  return (
    <div className="fg-key">
      <Field label="Sensor key" readOnly value={key} onFocus={(e) => e.target.select()} hint="Put this in the device as SENSOR_KEY, next to the sensor ID. Keep it private." />
      <button type="button" className="pill" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

// Chooses which sensor feeds a truck. The list refreshes while open, so a sensor switched on now shows up.
export default function SensorField({ form, vid }) {
  const [list, setList] = useState([]);
  const [prefix, setPrefix] = useState(null); // how this account's sensor IDs start; '' for the owner
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const load = () => send('GET', '/api/sensors').then((j) => { setList(j.sensors); setPrefix(j.prefix); }).catch(() => {});
    load(); const t = setInterval(load, 4000); return () => clearInterval(t);
  }, []);
  const [first] = useState(form.v.sensor_id);
  const id = form.v.sensor_id.trim().toUpperCase();
  const known = list.find((s) => s.id === id);
  const shown = list.filter((s) => s.seconds_ago != null && s.id !== first);
  const elsewhere = (s) => s?.vehicle_id && s.vehicle_id !== vid;
  const hint = !id ? (typing ? `The ID set inside the sensor.${prefix ? ` Yours start with ${prefix}` : ''}` : prefix === '' ? 'Temperatures are simulated until you choose a sensor.' : 'The truck shows no temperature or location until you choose a sensor.')
    : prefix && !id.startsWith(prefix) ? `Your sensor IDs start with ${prefix}. Set the same ID in the device.`
    : elsewhere(known) ? `This sensor is in ${known.truck_name} now. Saving moves it to this truck.`
      : known?.seconds_ago != null ? `Last reading ${known.temp == null ? '' : `${fmtT(known.temp)}C, `}${ago(known.seconds_ago)}.`
        : `No reading from this sensor yet. ${prefix === '' ? 'Temperatures are simulated until it sends one.' : 'The truck shows no temperature until it sends one.'}`;
  const bound = form.bind('sensor_id');
  return (
    <>
      <Field as="select" label="Sensor in this truck" {...bound} name={typing ? 'sensor_pick' : 'sensor_id'} value={typing ? TYPE : form.v.sensor_id}
        hint={typing ? undefined : hint} error={typing ? '' : bound.error}
        onChange={(e) => { const t = e.target.value === TYPE; setTyping(t); form.set('sensor_id', t ? (prefix ? `${prefix}01` : '') : e.target.value); }}>
        <option value="">No sensor</option>
        {first && <option value={first}>{first}</option>}
        {shown.map((s) => <option key={s.id} value={s.id}>{s.id} ({isLive(s) ? 'live' : `offline, ${ago(s.seconds_ago)}`}{elsewhere(s) ? `, in ${s.truck_name}` : ', free'})</option>)}
        <option value={TYPE}>Type a sensor ID</option>
      </Field>
      {typing && <Field label="Sensor ID" placeholder={`${prefix || 'FG-SENSOR-'}01`} autoCapitalize="characters" autoComplete="off" autoFocus hint={hint} {...bound} />}
      {id && (!prefix || id.startsWith(prefix)) && <SensorKey id={id} />}
    </>
  );
}
