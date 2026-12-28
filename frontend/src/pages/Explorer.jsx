import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { num, describePoint, nearestSensor, sensorLayout, STATUS_HEX, STATUS_TEXT, heatRGB, heatShift, rgbCss } from '../three/tempField.js';
import { variantFor } from '../three/variant.js';
import { deg0, limitsOf, oneProbe, sensorState, zoneLevel } from '../lib/fleet.js';
import BackButton, { leavePage } from '../components/BackButton.jsx';

const TruckScene = lazy(() => import('../three/Scene.jsx'));
const STATUS_LABEL = { ok: 'Safe', warn: 'Warning', crit: 'Critical', none: 'No data' };

function Hold({ label, onDown, onUp, className = '', children }) {
  const stop = () => onUp();
  return (
    <button type="button" className={`pad-btn ${className}`} aria-label={label}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); onDown(); }}
      onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop} onContextMenu={(e) => e.preventDefault()}>
      {children}
    </button>
  );
}

export default function Explorer() {
  const [fleet, setFleet] = useState(null);
  const [err, setErr] = useState('');
  const [vid, setVid] = useState(() => new URLSearchParams(window.location.search).get('v') || '');
  const [mode, setMode] = useState('orbit');
  const [doors, setDoors] = useState(false);
  const [heat, setHeat] = useState(false);
  const [cut, setCut] = useState(false);
  const [picked, setPicked] = useState(null);
  const [menu, setMenu] = useState(false);
  const moveRef = useRef({ f: 0, r: 0, u: 0 });

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch('/api/fleet/state', { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        if (r.status === 401 || r.redirected) { window.location.assign('/login'); return; }
        const j = await r.json();
        if (!alive) return;
        setFleet(j.fleet || {}); setErr('');
        setVid((cur) => (cur && j.fleet?.[cur] ? cur : Object.keys(j.fleet || {})[0] || ''));
      } catch (e) { if (alive) setErr('Live data unavailable. Retrying…'); }
    };
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const entry = fleet?.[vid];
  const variant = useMemo(() => (vid ? variantFor(vid, entry) : null), [vid, entry?.route_color, entry?.product]);
  const sensors = useMemo(() => (variant ? sensorLayout(variant.Lb) : []), [variant]);
  const temps = entry ? { rear: num(entry.temp_rear), mid: num(entry.temp_mid), front: num(entry.temp_front) } : null;
  const full = !!temps && Number.isFinite(temps.rear + temps.mid + temps.front); // all three points measured
  const lack = entry && sensorState(entry);
  const { min, max } = limitsOf(entry), lim = useMemo(() => ({ min, max }), [min, max]);

  useEffect(() => { setPicked(null); }, [vid]);
  useEffect(() => {
    if (vid) { const u = new URL(window.location.href); u.searchParams.set('v', vid); window.history.replaceState(null, '', u); }
  }, [vid]);

  const onPick = useCallback(({ point, temp }) => {
    if (!variant || temp == null) return; // nothing measured, so nothing to read there
    const info = describePoint(point, variant.Lb);
    const near = nearestSensor(point, sensors);
    const measured = near && near.d < 0.6;
    setPicked({ point, temp, status: zoneLevel(temp, lim), info, near: near?.s, measured });
  }, [variant, sensors, lim]);

  useEffect(() => {
    const keys = { KeyW: ['f', 1], ArrowUp: ['f', 1], KeyS: ['f', -1], ArrowDown: ['f', -1], KeyD: ['r', 1], ArrowRight: ['r', 1], KeyA: ['r', -1], ArrowLeft: ['r', -1], KeyE: ['u', 1], PageUp: ['u', 1], KeyQ: ['u', -1], PageDown: ['u', -1] };
    const dn = (e) => { const k = keys[e.code]; if (k && mode === 'inside') { moveRef.current[k[0]] = k[1]; e.preventDefault(); } if (e.code === 'Escape') setMode('orbit'); };
    const up = (e) => { const k = keys[e.code]; if (k) moveRef.current[k[0]] = 0; };
    window.addEventListener('keydown', dn); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); };
  }, [mode]);

  const hold = (axis, v) => ({ onDown: () => { moveRef.current[axis] = v; }, onUp: () => { moveRef.current[axis] = 0; } });
  const inside = mode === 'inside';
  const st = entry ? zoneLevel(entry.temp_mid ?? entry.temp_avg, lim) : 'none';

  return (
    <div className="xp">
      <header className="xp-top">
        <BackButton onClick={() => leavePage(vid ? `/?truck=${encodeURIComponent(vid)}` : '/')} />
        <div className="xp-title"><b>Truck Explorer</b><span>{entry ? `${vid} · ${entry.name || ''}` : fleet ? 'No trucks yet' : 'Loading fleet…'}</span></div>
        <button className="xp-menu-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>Fleet</button>
      </header>

      <aside className={`xp-fleet ${menu ? 'open' : ''}`} aria-label="Fleet trucks">
        <h2>Fleet <small>tap a truck to open it</small></h2>
        {fleet && Object.entries(fleet).map(([id, v]) => {
          const t = num(v.temp_mid ?? v.temp_avg), s = zoneLevel(t, limitsOf(v));
          return (
            <button key={id} className={`xp-card ${id === vid ? 'on' : ''}`} onClick={() => { setVid(id); setMode('orbit'); setDoors(false); setMenu(false); }}>
              <span className="dot" style={{ background: STATUS_HEX[s] }} />
              <span className="xp-card-main"><b className="mono">{id}</b><em>{v.name || v.driver || ''}</em></span>
              <span className="xp-card-t mono" style={{ color: STATUS_HEX[s] }}>{Number.isFinite(t) ? `${t.toFixed(1)}°` : '—'}</span>
            </button>
          );
        })}
        {!fleet && !err && <p className="muted">Loading…</p>}
        {err && <p className="muted" role="status">{err}</p>}
      </aside>

      <main className="xp-stage">
        {vid && entry && (
          <Suspense fallback={<div className="xp-loading">Building truck…</div>}>
            <TruckScene key={vid} vid={vid} entry={entry} mode={mode} doorsOpen={doors} heat={heat && full} cutaway={cut} picked={picked} onPick={onPick} moveRef={moveRef} autoRotate={!picked && mode === 'orbit'} fov={inside ? 70 : 38} />
          </Suspense>
        )}

        <div className="xp-toolbar" role="toolbar" aria-label="View controls">
          <button className={`chip ${inside ? 'on' : ''}`} onClick={() => { setMode(inside ? 'orbit' : 'inside'); setPicked(null); }}>{inside ? 'Exit cargo' : 'Enter cargo area'}</button>
          <button className={`chip ${doors ? 'on' : ''}`} onClick={() => setDoors((d) => !d)} disabled={inside}>{doors || inside ? 'Close doors' : 'Open doors'}</button>
          <button className={`chip ${cut ? 'on' : ''}`} onClick={() => { setCut((c) => !c); setPicked(null); }} disabled={inside}>Cutaway</button>
          {full && <button className={`chip ${heat ? 'on' : ''}`} onClick={() => setHeat((h) => !h)}>Heat map</button>}
        </div>

        <div className="xp-hint" role="status">
          {inside ? 'Drag to look · W A S D to walk · Q / E to go down / up' + (full ? ' · tap any surface or box for its temperature' : '')
            : cut && full ? 'Cutaway on — tap anywhere inside the cargo area to read its temperature'
            : 'Drag to rotate · scroll to zoom · tap “Enter cargo area” to step inside'}
        </div>

        {inside && (
          <div className="xp-pad">
            <div className="pad-grid">
              <span /><Hold label="Walk forward" {...hold('f', 1)}>▲</Hold><span />
              <Hold label="Step left" {...hold('r', -1)}>◀</Hold><Hold label="Walk back" {...hold('f', -1)}>▼</Hold><Hold label="Step right" {...hold('r', 1)}>▶</Hold>
            </div>
            <div className="pad-v">
              <Hold label="Move up" {...hold('u', 1)}>⬆ Up</Hold>
              <Hold label="Move down" {...hold('u', -1)}>⬇ Down</Hold>
            </div>
          </div>
        )}

        {entry && (
          <section className="xp-readout" aria-live="polite">
            {picked ? (
              <>
                <div className="rd-head"><span className="dot" style={{ background: STATUS_HEX[picked.status] }} />
                  <b>Selected point</b>
                  <button className="rd-x" onClick={() => setPicked(null)} aria-label="Clear selection">×</button></div>
                <div className="rd-temp mono" style={{ color: STATUS_HEX[picked.status] }}>{picked.temp == null ? '—' : `${picked.temp.toFixed(1)} °C`}</div>
                <div className="rd-status" style={{ color: STATUS_HEX[picked.status] }}>{STATUS_LABEL[picked.status]} · {STATUS_TEXT[picked.status]}</div>
                <div className={`rd-tag ${picked.measured ? 'm' : 'e'}`}>{picked.measured ? `Measured · sensor ${picked.near.code} ${picked.near.label}` : `Estimated · between sensors (nearest ${picked.near?.code} ${picked.near?.label})`}</div>
                <dl className="rd-grid">
                  <dt>From rear door</dt><dd>{picked.info.fromRear.toFixed(1)} m</dd>
                  <dt>Height</dt><dd>{picked.info.height.toFixed(1)} m · {picked.info.level}</dd>
                  <dt>Position</dt><dd>{picked.info.side}</dd>
                </dl>
              </>
            ) : (
              <>
                <div className="rd-head"><span className="dot" style={{ background: STATUS_HEX[st] }} /><b>{vid}</b></div>
                {lack && <p className="rd-note"><b>{lack.title}.</b> {lack.text}</p>}
                <div className="rd-sens">
                  {oneProbe(entry) ? <div className="rd-s"><span className="mono">Temperature</span><b className="mono" style={{ color: STATUS_HEX[st] }}>{temps.mid.toFixed(1)}°C</b></div>
                    : sensors.filter((s) => Number.isFinite(temps[s.key])).map((s) => { const t = temps[s.key]; return (
                    <div key={s.key} className="rd-s"><span className="mono">{s.code} · {s.label}</span><b className="mono" style={{ color: STATUS_HEX[zoneLevel(t, lim)] }}>{Number.isFinite(t) ? `${t.toFixed(1)}°C` : '—'}</b></div>
                  ); })}
                </div>
                {full && <p className="rd-note">{inside || cut ? 'Tap a point in the cargo area to read its temperature.' : 'Enter the cargo area or switch on Cutaway, then tap any point.'}</p>}
              </>
            )}
            {full && <><div className="rd-legend" aria-label="Temperature scale"><i style={{ background: `linear-gradient(90deg, ${[-10, -4, 0, 1.5, 3, 6].map((d) => rgbCss(heatRGB(max + d + heatShift(max)))).join(',')})` }} /><span>{deg0(max - 10)}</span><span>{deg0(max)} limit</span><span>{deg0(max + 6)}</span></div>
            <p className="rd-foot">Sensors measure 3 points (T1 front, T2 middle, T3 rear). Other points are estimated between them.</p></>}
          </section>
        )}
      </main>
    </div>
  );
}
