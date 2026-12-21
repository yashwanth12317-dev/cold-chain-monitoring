import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FleetMap from './FleetMap.jsx';
import Detail from './Detail.jsx';
import { TruckCard, AlertCard } from './Parts.jsx';
import { useFleet, levelOf } from '../lib/fleet.js';
import './console.css';

const VIEWS = [['live', 'Live'], ['fleet', 'Fleet'], ['alerts', 'Alerts']];
const ORDER = { crit: 0, warn: 1, ok: 2 };

function Clock() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 1000); return () => clearInterval(i); }, []);
  return <span className="clock mono">{t.toLocaleTimeString('en-GB')}</span>;
}

function Profile({ name }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    const c = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', c); return () => document.removeEventListener('pointerdown', c);
  }, []);
  return (
    <div className="profile" ref={ref}>
      <button className="avatar" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label="Account menu">{(name || 'U')[0].toUpperCase()}</button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-who"><b>{name || 'Operator'}</b><span>Fleet Administrator</span></div>
          <a role="menuitem" href="/api/export/csv">Export telemetry CSV</a>
          <a role="menuitem" href="/classic">Classic console</a>
          <a role="menuitem" href="/logout" className="out">Sign out</a>
        </div>
      )}
    </div>
  );
}

export default function Console() {
  const { data, error, setData } = useFleet(3000);
  const [view, setView] = useState(() => (VIEWS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : 'live'));
  const [sel, setSel] = useState(null);
  const [layer, setLayer] = useState('light');
  const [acking, setAcking] = useState(null);
  const [me, setMe] = useState('');
  const [arrive] = useState(() => { try { const a = sessionStorage.getItem('fg-arrive'); sessionStorage.removeItem('fg-arrive'); return !!a; } catch (e) { return false; } });
  const [sheet, setSheet] = useState(false);     // phone bottom sheet: peek or expanded
  const [q, setQ] = useState('');
  useEffect(() => { fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => setMe(j.name || '')).catch(() => {}); }, []);
  useEffect(() => { history.replaceState(null, '', view === 'live' ? location.pathname : `#${view}`); }, [view]);

  const fleet = data?.fleet;
  const list = useMemo(() => Object.values(fleet || {}).sort((a, b) => ORDER[levelOf(a)] - ORDER[levelOf(b)] || a.vehicle_id.localeCompare(b.vehicle_id)), [fleet]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? list.filter((v) => [v.vehicle_id, v.name, v.driver, v.route_name].some((x) => String(x || '').toLowerCase().includes(t))) : list;
  }, [list, q]);
  const alerts = data?.active_alerts || [];
  const sum = data?.fleet_summary;
  // Side panel: newest alert per truck, critical first.
  const latest = useMemo(() => {
    const m = new Map();
    alerts.forEach((a) => { const e = m.get(a.vehicle_id); if (!e) m.set(a.vehicle_id, { a, more: 0 }); else e.more += 1; });
    return [...m.values()].sort((x, y) => (x.a.alert_level === 'Critical' ? 0 : 1) - (y.a.alert_level === 'Critical' ? 0 : 1));
  }, [alerts]);
  const open = useCallback((vid) => { setSel(vid); setView('live'); }, []);
  const ack = async (a) => {
    setAcking(a.id);
    try {
      const r = await fetch('/api/alerts/acknowledge', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alert_id: a.id, operator_name: me || 'Fleet Dispatcher', action_note: 'Acknowledged from FrostGuard console.' }) });
      if (r.ok) setData((d) => ({ ...d, active_alerts: d.active_alerts.filter((x) => x.id !== a.id), audit_log: [{ ...a, ack_time: new Date().toLocaleTimeString('en-GB'), responder: me }, ...(d.audit_log || [])] }));
    } finally { setAcking(null); }
  };

  return (
    <div className={`console v-${view} ${sel ? 'has-sel' : ''} ${arrive ? 'arrive' : ''}`}>
      <header className="bar">
        <a className="logo" href="/" aria-label="FrostGuard home"><span className="flake" aria-hidden="true">❄</span><span>Frost<b>Guard</b></span></a>
        <nav className="seg" aria-label="Views">
          {VIEWS.map(([k, n]) => (
            <button key={k} className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} onClick={() => setView(k)}>
              {n}{k === 'alerts' && alerts.length > 0 && <b className="badge">{alerts.length}</b>}
            </button>
          ))}
        </nav>
        <div className="bar-r">
          <span className={`live ${error ? 'off' : ''}`}><i />{error ? 'Reconnecting' : 'Live'}</span>
          <Clock />
          <Profile name={me} />
        </div>
      </header>

      {view === 'live' && (
        <>
          <div className="map-wrap">
            {fleet && <FleetMap fleet={fleet} hubs={data.hubs} selected={sel} onSelect={setSel} geoKey={data.geoapify_api_key} layer={layer} padding={[90, sel ? 440 : 40, 360, 400]} />}
            <div className="layer-tog seg sm" role="tablist" aria-label="Map style">
              {[['light', 'Map'], ['satellite', 'Satellite']].map(([k, n]) => <button key={k} role="tab" aria-selected={layer === k} className={layer === k ? 'on' : ''} onClick={() => setLayer(k)}>{n}</button>)}
            </div>
          </div>
          <div className={`sheet ${sheet ? 'open' : ''}`}>
            <button type="button" className="grab" onClick={() => setSheet((o) => !o)} aria-expanded={sheet} aria-label={sheet ? 'Show less' : 'Show more'}><i /></button>
            <section className="side" aria-label="Fleet status and alerts">
              <div className="panel status">
                <span className="kicker">{data?.region || 'Fleet'} · {data?.timestamp?.slice(11) || '—'}</span>
                <div className="nums">
                  <div><b>{sum?.total_transports ?? '–'}</b><span>Trucks</span></div>
                  <div className="ok"><b>{sum?.safe_count ?? '–'}</b><span>Nominal</span></div>
                  <div className="warn"><b>{sum?.warning_count ?? '–'}</b><span>Warning</span></div>
                  <div className="crit"><b>{sum?.critical_count ?? '–'}</b><span>Critical</span></div>
                </div>
                {sum && <div className="mix" aria-hidden="true"><i className="ok" style={{ flex: sum.safe_count }} /><i className="warn" style={{ flex: sum.warning_count }} /><i className="crit" style={{ flex: sum.critical_count }} /></div>}
              </div>
              <div className="panel alerts">
                <div className="p-head"><h2>Alerts</h2><span className="kicker">{alerts.length ? `${latest.length} truck${latest.length > 1 ? 's' : ''} · ${alerts.length} open` : 'All clear'}</span></div>
                {alerts.length === 0 && <p className="calm">No open alerts. Every truck is holding temperature.</p>}
                <div className="alist">{latest.map(({ a, more }) => <AlertCard key={a.id} a={a} more={more} onAck={ack} onOpen={open} busy={acking === a.id} />)}</div>
              </div>
            </section>
            <section className="rail" aria-label="Trucks">
              <div className="rail-head">
                <label className="find"><span aria-hidden="true">⌕</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a truck, driver or route" aria-label="Find a truck" /></label>
              </div>
              {shown.length === 0 && <p className="calm">No truck matches “{q}”.</p>}
              <div className="rail-in">{shown.map((v) => <TruckCard key={v.vehicle_id} v={v} selected={sel === v.vehicle_id} onClick={() => setSel(sel === v.vehicle_id ? null : v.vehicle_id)} />)}</div>
            </section>
          </div>
          {sel && fleet?.[sel] && <Detail v={fleet[sel]} onClose={() => setSel(null)} />}
        </>
      )}

      {view === 'fleet' && (
        <main className="page">
          <div className="page-head"><span className="kicker">Fleet · {list.length} refrigerated trucks</span><h1>Every truck. Every degree.</h1></div>
          <div className="grid">{list.map((v) => <TruckCard key={v.vehicle_id} v={v} big onClick={() => open(v.vehicle_id)} />)}</div>
        </main>
      )}

      {view === 'alerts' && (
        <main className="page">
          <div className="page-head"><span className="kicker">Incidents</span><h1>{alerts.length ? `${alerts.length} need attention.` : 'All clear.'}</h1></div>
          <div className="agrid">{alerts.map((a) => <AlertCard key={a.id} a={a} onAck={ack} onOpen={open} busy={acking === a.id} />)}</div>
          <h2 className="sub">Resolved</h2>
          <div className="table-wrap">
            <table className="log">
              <thead><tr><th>Time</th><th>Vehicle</th><th>Event</th><th>Level</th><th>Responder</th><th>Action</th></tr></thead>
              <tbody>{(data?.audit_log || []).map((a, i) => (
                <tr key={a.id + i}><td className="mono">{a.ack_time || a.timestamp}</td><td className="mono">{a.vehicle_id}</td><td>{a.condition}</td><td><span className={`st ${a.alert_level === 'Critical' ? 'crit' : a.alert_level === 'Warning' ? 'warn' : 'ok'}`}><i />{a.alert_level}</span></td><td>{a.responder || '—'}</td><td>{a.action_taken || '—'}</td></tr>
              ))}{!(data?.audit_log || []).length && <tr><td colSpan={6} className="calm">Nothing resolved yet.</td></tr>}</tbody>
            </table>
          </div>
        </main>
      )}
    </div>
  );
}
