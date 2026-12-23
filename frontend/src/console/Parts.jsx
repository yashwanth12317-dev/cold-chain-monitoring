import { useEffect, useMemo, useState } from 'react';
import { deg0, levelOf, limitsOf, oneProbe, sensorState, shortTime, tripTowns, LEVEL_TEXT, fmtT, truckImg, zoneLevel } from '../lib/fleet.js';
import { HoldButton, GlideTabs, Magnetic, Skel } from './motion.jsx';

export function TruckImage({ v, className = '' }) {
  const [ok, setOk] = useState(true);
  return ok
    ? <img className={`truck-img ${className}`} src={truckImg(v)} alt={`Refrigerated truck ${v.vehicle_id}`} loading="lazy" decoding="async" onError={() => setOk(false)} />
    : <div className={`truck-img ph ${className}`} aria-hidden="true" />;
}

export function Status({ v }) {
  const lv = levelOf(v);
  return <span className={`st ${lv}`}><i />{LEVEL_TEXT[lv] || sensorState(v)?.chip}</span>;
}

// The yellow totals panel at the top of Fleet, Warehouses and Alerts.
export function Summary({ kicker, what = 'Trucks', fine = 'Nominal', total, ok, warn, crit, none = 0 }) {
  return (
    <div className="panel status">
      <span className="kicker">{kicker}</span>
      <div className={`nums ${none ? 'five' : ''}`}>
        <div><b>{total ?? '–'}</b><span>{what}</span></div>
        <div className="ok"><b>{ok ?? '–'}</b><span>{fine}</span></div>
        <div className="warn"><b>{warn ?? '–'}</b><span>Warning</span></div>
        <div className="crit"><b>{crit ?? '–'}</b><span>Critical</span></div>
        {none > 0 && <div><b>{none}</b><span>No data</span></div>}
      </div>
      {total != null && <div className="mix" aria-hidden="true"><i className="ok" style={{ flex: ok }} /><i className="warn" style={{ flex: warn }} /><i className="crit" style={{ flex: crit }} />{none > 0 && <i className="none" style={{ flex: none }} />}</div>}
    </div>
  );
}

// Three-zone bar: rear → middle → front, scaled around this truck's limits, which are marked. Zones without a sensor are left out.
export function Zones({ v, labels = false }) {
  const zs = [['Rear', v.temp_rear], ['Mid', v.temp_mid], ['Front', v.temp_front]].filter(([, t]) => t != null);
  if (!zs.length || oneProbe(v)) return null;
  const lim = limitsOf(v), lo = lim.min == null ? lim.max - 8 : lim.min - 6, hi = lim.min == null ? lim.max + 8 : lim.max + 6;
  const pct = (t) => Math.max(0, Math.min(100, ((+t - lo) / (hi - lo)) * 100));
  return (
    <div className={`zones ${labels ? 'lab' : ''}`}>
      {zs.map(([n, t]) => {
        const lv = zoneLevel(t, lim);
        return (
          <div key={n} className="zone">
            {labels && <span className="kicker">{n}</span>}
            <div className="zbar"><i className={lv} style={{ width: `${pct(t)}%` }} /><b style={{ left: `${pct(lim.max)}%` }} />{lim.min != null && <b style={{ left: `${pct(lim.min)}%` }} />}</div>
            <span className={`zt ${lv}`}>{fmtT(t)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function TruckCard({ v, selected, onClick, big = false }) {
  const lv = levelOf(v);
  return (
    <button type="button" className={`tcard ${lv} ${selected ? 'sel' : ''} ${big ? 'big' : ''}`} onClick={onClick} aria-pressed={selected}>
      <div className="tc-top"><span className="plate">{v.vehicle_id}</span><Status v={v} /></div>
      <TruckImage v={v} />
      <div className="tc-name">{v.name}</div>
      {v.data_source === 'none' ? <div className="tc-none"><b>{sensorState(v).title}</b><span>{sensorState(v).text}</span></div> : (
        <div className="tc-row">
          <div className="tc-temp"><b>{fmtT(v.temp_avg)}</b><span>{oneProbe(v) ? 'C' : 'C avg'}</span></div>
          <div className="tc-specs">
            {v.door_status != null && <span><em>Door</em>{v.door_status}</span>}
            {v.speed_kmh != null && <span><em>Speed</em>{Math.round(v.speed_kmh)} km/h</span>}
            {!v.trip_id ? <span><em>Trip</em>None</span> : v.eta != null && <span><em>ETA</em>{v.eta}</span>}
          </div>
        </div>
      )}
      <Zones v={v} />
      {v.progress != null && <div className="tc-prog" aria-label={`${Math.round(v.progress * 100)}% of route`}><i style={{ width: `${v.progress * 100}%` }} /></div>}
      {big && <div className="tc-foot">{v.trip_id && <span>{v.product}</span>}<span>{v.trip_id ? tripTowns(v).join(' to ') : v.route_name}</span></div>}
    </button>
  );
}

export function AlertCard({ a, onAck, onOpen }) {
  const lv = a.alert_level === 'Critical' ? 'crit' : 'warn';
  const [note, setNote] = useState('');
  return (
    <article className={`acard ${lv}`}>
      <header><span className={`st ${lv}`}><i />{a.alert_level}</span><time>{a.timestamp}</time></header>
      <h3>{a.condition}</h3>
      <p>{a.event_class}</p>
      {a.recovered && <p className="more">Back to normal since {a.recovered}</p>}
      <dl>
        <div><dt>Vehicle</dt><dd className="mono">{a.vehicle_id}</dd></div>
        {oneProbe(a) ? <div><dt>Temperature</dt><dd className="mono">{fmtT(a.temp_mid)}</dd></div>
          : <div><dt>Rear / Mid / Front</dt><dd className="mono">{fmtT(a.temp_rear)} · {fmtT(a.temp_mid)} · {fmtT(a.temp_front)}</dd></div>}
        {a.door_status != null && <div><dt>Door</dt><dd>{a.door_status}</dd></div>}
      </dl>
      <input className="ack-note" type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you do? (optional)" aria-label={`What did you do about ${a.vehicle_id}?`} />
      <div className="acts">
        <Magnetic strength={0.2}><button type="button" className="pill" onClick={() => onOpen(a.vehicle_id)}>Locate</button></Magnetic>
        <HoldButton label={`Hold to acknowledge alert on ${a.vehicle_id}`} holding="Hold to confirm…" done="Acknowledged" onConfirm={() => onAck(a, note.trim())}>Hold to acknowledge</HoldButton>
      </div>
    </article>
  );
}

// Temperature history: three zone lines with this truck's limits.
export function HistoryChart({ v }) {
  const vid = v.vehicle_id, { min, max } = limitsOf(v);
  const [mins, setMins] = useState(60);
  const [pts, setPts] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetch(`/api/telemetry/history?vehicle_id=${encodeURIComponent(vid)}&minutes=${mins}`, { credentials: 'same-origin' })
      .then((r) => r.json()).then((j) => { if (alive) setPts((j.points || []).filter((p) => p.temp_front != null || p.temp_mid != null || p.temp_rear != null)); }).catch(() => alive && setPts([]));
    load(); const t = setInterval(load, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [vid, mins]);
  const W = 360, H = 150, P = 6;
  const geo = useMemo(() => {
    if (!pts || pts.length < 2) return null;
    const all = pts.flatMap((p) => [p.temp_front, p.temp_mid, p.temp_rear]).filter((x) => x != null);
    const lo = Math.min(min == null ? max - 6 : min - 2, ...all) - 0.5, hi = Math.max(max + 4, ...all) + 0.5;
    const x = (i) => P + (i / (pts.length - 1)) * (W - 2 * P), y = (t) => P + ((hi - t) / (hi - lo)) * (H - 2 * P);
    const line = (k) => pts.map((p, i) => (p[k] == null ? '' : `${i && pts[i - 1][k] != null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`)).join(' ');
    return { one: pts.every(oneProbe), front: line('temp_front'), mid: line('temp_mid'), rear: line('temp_rear'), lim: y(max), low: min == null ? null : y(min), lo, hi, first: pts[0].t, last: pts[pts.length - 1].t };
  }, [pts, min, max]);
  return (
    <div className="hist">
      <div className="hist-head">
        <span className="kicker">Temperature · last {mins >= 60 ? `${mins / 60} h` : `${mins} min`}</span>
        <GlideTabs id={`hist-${vid}`} className="sm" label="History range" items={[15, 60, 360].map((m) => [m, m >= 60 ? `${m / 60}H` : `${m}M`])} value={mins} onChange={(m) => { setPts(null); setMins(m); }} />
      </div>
      {geo ? (
        <svg viewBox={`0 0 ${W} ${H}`} className="hist-svg" role="img" aria-label="Zone temperature history">
          <line x1={P} x2={W - P} y1={geo.lim} y2={geo.lim} className="lim" />
          <text x={W - P} y={geo.lim - 4} textAnchor="end" className="limt">{deg0(max)} LIMIT</text>
          {geo.low != null && <><line x1={P} x2={W - P} y1={geo.low} y2={geo.low} className="lim" /><text x={W - P} y={geo.low + 11} textAnchor="end" className="limt">{deg0(min)} LIMIT</text></>}
          <path d={geo.rear} className="l rear" /><path d={geo.mid} className="l mid" /><path d={geo.front} className="l front" />
        </svg>
      ) : pts ? <div className="hist-empty">Not enough data yet</div> : <Skel className="hist-skel" />}
      <div className="hist-leg">{geo?.one ? <span><i className="mid" />Temperature</span> : <><span><i className="rear" />Rear</span><span><i className="mid" />Middle</span><span><i className="front" />Front</span></>}{geo && <span className="mono t">{shortTime(geo.first)} → {shortTime(geo.last)}</span>}</div>
    </div>
  );
}

// Shown where a new account has nothing yet: what to add first, and the button for it.
export const Empty = ({ title, text, action, onAction, plus = true }) => (
  <section className="empty"><h2>{title}</h2><p>{text}</p><button type="button" className={plus ? 'add' : 'pill go'} onClick={onAction}>{action}</button></section>
);
