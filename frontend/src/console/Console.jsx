import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import FleetMap from './FleetMap.jsx';
import Detail from './Detail.jsx';
import { TruckCard, AlertCard, Empty, Status, Summary } from './Parts.jsx';
import { useFleet, levelOf, etaText, fmtT, sensorState } from '../lib/fleet.js';
import { GlideTabs, Magnetic, HoldButton, ProgressButton, OriginPop, SearchExpand, VelocityTilt, Handoff, handItem, Skel, downloadWithProgress } from './motion.jsx';
import Trips from './Trips.jsx';
import TruckForm from '../forms/TruckForm.jsx';
import TripForm from '../forms/TripForm.jsx';
import './console.css';

const Warehouse = lazy(() => import('../warehouse/Warehouse.jsx'));

const VIEWS = [['live', 'Live'], ['fleet', 'Fleet'], ['trips', 'Trips'], ['warehouses', 'Warehouses'], ['alerts', 'Alerts']];
const ORDER = { crit: 0, warn: 1, ok: 2, none: 3 };
const post = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

// Warehouses have a real address (/warehouse/salem), the other views use a # after it.
const viewFromUrl = () => {
  if (/^\/warehouse(\/|$)/.test(location.pathname)) return 'warehouses';
  const h = location.hash.slice(1);
  return VIEWS.some(([k]) => k === h) ? h : 'live';
};

// Account menu: grows out of the avatar (origin-aware).
function Profile({ me }) {
  const name = me.name;
  const [open, setOpen] = useState(false);
  const ref = useRef(), btn = useRef();
  useEffect(() => {
    const c = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', c); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('pointerdown', c); document.removeEventListener('keydown', k); };
  }, []);
  const origin = useCallback(() => { const r = btn.current?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, []);
  return (
    <div className="profile" ref={ref}>
      <Magnetic strength={0.35}>
        <button ref={btn} className="avatar" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label="Account menu">{(name || 'U')[0].toUpperCase()}</button>
      </Magnetic>
      <AnimatePresence>
        {open && (
          <OriginPop className="menu" role="menu" origin={origin}>
            <div className="menu-who"><b>{name || 'Operator'}</b><span>{me.role}</span></div>
            {me.is_owner && <a role="menuitem" href="/people">People</a>}
            <ProgressButton className="menu-btn" done="Saved" run={(set) => downloadWithProgress('/api/export/csv', 'frostguard_telemetry.csv', set)}>Export telemetry CSV</ProgressButton>
            {me.is_owner && <a role="menuitem" href="/classic">Classic console</a>}
            <HoldButton tone="danger" className="menu-hold" label="Hold to sign out" holding="Hold to sign out…" done="Signing out" ms={900} onConfirm={() => { window.location.assign('/logout'); }}>Sign out</HoldButton>
          </OriginPop>
        )}
      </AnimatePresence>
    </div>
  );
}

const CardSkel = () => (
  <div className="tcard big skel-card">
    <div className="tc-top"><Skel style={{ width: 96, height: 22 }} /><Skel style={{ width: 70, height: 22 }} /></div>
    <Skel className="skel-img" />
    <Skel style={{ width: '60%', height: 18 }} />
    <div className="tc-row"><Skel style={{ width: 90, height: 32 }} /><Skel style={{ width: 80, height: 40 }} /></div>
    <Skel style={{ width: '100%', height: 8 }} />
  </div>
);
const AlertSkel = () => (
  <div className="acard skel-card"><Skel style={{ width: 80, height: 22 }} /><Skel style={{ width: '70%', height: 20, marginTop: 12 }} /><Skel style={{ width: '50%', height: 14, marginTop: 8 }} /><Skel style={{ width: '100%', height: 60, marginTop: 12 }} /></div>
);

export default function Console() {
  const { data, error, setData, refresh } = useFleet(3000);
  const [view, setView] = useState(viewFromUrl);
  const [sel, setSel] = useState(null);           // truck open in the detail drawer (every view but Live)
  const [pin, setPin] = useState(null);           // { id, pt } truck picked on the live map
  const [layer, setLayer] = useState('light');
  const [me, setMe] = useState({ name: '', role: '', is_owner: false });
  const [form, setForm] = useState(null);         // { kind: 'truck' | 'trip', truck, start } while a form is open
  const [saves, setSaves] = useState(0);          // counts saved forms, so the warehouse view reloads too
  const [arrive] = useState(() => { try { const a = sessionStorage.getItem('fg-arrive'); sessionStorage.removeItem('fg-arrive'); return !!a; } catch (e) { return false; } });
  const [q, setQ] = useState('');
  useEffect(() => { fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => setMe(j)).catch(() => {}); }, []);
  useEffect(() => { if (viewFromUrl() !== view) history.replaceState(null, '', view === 'warehouses' ? '/warehouse' : view === 'live' ? '/' : `/#${view}`); }, [view]);
  useEffect(() => { const back = () => setView(viewFromUrl()); window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back); }, []);
  useEffect(() => { if (view === 'live') setSel(null); else setPin(null); }, [view]);

  const fleet = data?.fleet;
  const list = useMemo(() => Object.values(fleet || {}).sort((a, b) => ORDER[levelOf(a)] - ORDER[levelOf(b)] || a.vehicle_id.localeCompare(b.vehicle_id)), [fleet]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? list.filter((v) => [v.vehicle_id, v.name, v.driver, v.route_name, v.product].some((x) => String(x || '').toLowerCase().includes(t))) : list;
  }, [list, q]);
  const places = useMemo(() => Object.entries(data?.hubs || {}).map(([id, h]) => ({ id, city: h.city })).sort((a, b) => a.city.localeCompare(b.city)), [data?.hubs]);
  const alerts = data?.active_alerts || [];
  const log = data?.audit_log || [];
  const sum = data?.fleet_summary;
  const kicker = `${data?.region || 'Fleet'} · ${data?.timestamp?.slice(11) || '—'}`;

  const locate = useCallback((vid) => { setView('live'); setPin({ id: vid, pt: null }); }, []);
  const details = useCallback((vid) => { setView('fleet'); setTimeout(() => setSel(vid), 0); }, []);
  const saved = () => { setForm(null); setSaves((n) => n + 1); refresh(); };
  const ack = async (a, note) => {
    const r = await post('/api/alerts/acknowledge', { alert_id: a.id, operator_name: me.name || 'Fleet Dispatcher', action_note: note || 'Acknowledged from FrostGuard console.' });
    if (!r.ok) return false;
    setTimeout(() => setData((d) => ({ ...d, active_alerts: d.active_alerts.filter((x) => x.id !== a.id), audit_log: [{ ...a, ack_time: new Date().toLocaleTimeString('en-GB'), responder: me.name, action_taken: note || 'Acknowledged from FrostGuard console.' }, ...(d.audit_log || [])] })), 450);
    return true;
  };
  const clearLog = async () => {
    const r = await post('/api/alerts/history/clear');
    if (!r.ok) return false;
    setTimeout(() => setData((d) => ({ ...d, audit_log: [] })), 450);
    return true;
  };

  // A new account has no trucks yet: say what to add first instead of showing an empty page.
  const empty = fleet && !list.length && (places.length
    ? <Empty title="Add your first truck" text="Give it a number plate and a name, and choose the warehouse where it is parked." action="Add truck" onAction={() => setForm({ kind: 'truck' })} />
    : <Empty title="Start with a warehouse" text="This is your own private space. Add a warehouse first, then a truck to park there." plus={false} action="Go to Warehouses" onAction={() => setView('warehouses')} />);

  const pv = pin && fleet?.[pin.id];
  const mapEl = useRef(null);
  const pinOrigin = useCallback(() => {
    if (!pin?.pt) return null;
    const r = mapEl.current?.getBoundingClientRect();
    return r && { x: r.left + pin.pt.x, y: r.top + pin.pt.y };
  }, [pin]);

  return (
    <MotionConfig reducedMotion="user">
      <div className={`console v-${view} ${arrive ? 'arrive' : ''}`}>
        <header className="bar">
          <a className="logo" href="/" aria-label="FrostGuard home"><span className="flake" aria-hidden="true">❄</span><span>Frost<b>Guard</b></span></a>
          <nav aria-label="Views">
            <GlideTabs id="views" role="navigation" items={VIEWS} value={view} onChange={setView} magnetic
              badge={(k) => k === 'alerts' && alerts.length > 0 && <b className="badge">{alerts.length}</b>} />
          </nav>
          <div className="bar-r">
            {error && <span className="live off" role="status"><i />Reconnecting</span>}
            <Profile me={me} />
          </div>
        </header>

        {/* LIVE: only the map and the trucks on it */}
        {view === 'live' && (
          <div className="map-wrap" ref={mapEl}>
            {fleet && <FleetMap fleet={fleet} hubs={data.hubs} selected={pin?.id || null} geoKey={data.geoapify_api_key} layer={layer}
              onSelect={(id, pt) => setPin((p) => (p?.id === id ? null : { id, pt }))} onBackground={() => setPin(null)} />}
            <AnimatePresence>{!fleet && <motion.div key="mskel" className="map-skel" exit={{ opacity: 0, transition: { duration: 0.3 } }} aria-label="Loading map"><Skel className="map-skel-in" /></motion.div>}</AnimatePresence>
            <div className="layer-tog"><GlideTabs id="layer" className="sm" label="Map style" items={[['light', 'Map'], ['satellite', 'Satellite']]} value={layer} onChange={setLayer} /></div>
            {empty && <div className="empty-map">{empty}</div>}
            <AnimatePresence>
              {pv && (
                <OriginPop key={pv.vehicle_id} className={`pin-card ${levelOf(pv)}`} origin={pinOrigin} role="dialog" aria-label={`${pv.vehicle_id} on the map`}>
                  <div className="pc-top"><span className="plate">{pv.vehicle_id}</span><Status v={pv} /><button className="x sm" onClick={() => setPin(null)} aria-label="Close">×</button></div>
                  <div className="pc-name">{pv.name}</div>
                  {pv.data_source === 'none' ? <p className="pc-none"><b>{sensorState(pv).title}.</b> {sensorState(pv).text}</p>
                    : <div className="pc-row"><b>{fmtT(pv.temp_avg)}</b><span>{pv.speed_kmh != null && <>{Math.round(pv.speed_kmh)} km/h<br /></>}{etaText(pv)}</span></div>}
                  <Magnetic strength={0.15} className="block"><button className="pill go wide" onClick={() => details(pv.vehicle_id)}>Truck details</button></Magnetic>
                </OriginPop>
              )}
            </AnimatePresence>
          </div>
        )}

        {view === 'fleet' && (
          <main className="page">
            <div className="page-head row">
              <div><span className="kicker">Fleet · {fleet ? list.length : '–'} refrigerated {list.length === 1 ? 'truck' : 'trucks'}</span><h1>Every truck. Every degree.</h1></div>
              <div className="head-acts">
                <SearchExpand value={q} onChange={setQ} placeholder="Find a truck, driver, route or cargo" />
                <button type="button" className="add" disabled={!fleet} onClick={() => setForm({ kind: 'truck' })}>Add truck</button>
              </div>
            </div>
            <Summary total={sum?.total_transports} ok={sum?.safe_count} warn={sum?.warning_count} crit={sum?.critical_count} none={sum?.no_data_count} kicker={kicker} />
            <Handoff ready={!!fleet} className="grid" skeleton={Array.from({ length: 8 }, (_, i) => <CardSkel key={i} />)}>
              {shown.map((v) => (
                <motion.div key={v.vehicle_id} variants={handItem} layout="position">
                  <VelocityTilt><TruckCard v={v} big selected={sel === v.vehicle_id} onClick={() => setSel(sel === v.vehicle_id ? null : v.vehicle_id)} /></VelocityTilt>
                </motion.div>
              ))}
            </Handoff>
            {empty}
            {list.length > 0 && shown.length === 0 && <p className="calm">No truck matches “{q}”.</p>}
          </main>
        )}

        {view === 'trips' && (
          <Trips empty={empty} list={list} past={data?.past_trips || []} ready={!!fleet} refresh={refresh} onOpen={(id) => setSel(sel === id ? null : id)}
            onStart={(start) => setForm({ kind: 'trip', start })} onEdit={(truck) => setForm({ kind: 'trip', truck })} />
        )}

        {view === 'warehouses' && (
          <Suspense fallback={<main className="page"><Skel style={{ width: '60%', height: 76, marginTop: 40 }} /></main>}>
            <Warehouse kicker={kicker} saves={saves} onForm={setForm} onOpen={(id) => setSel(sel === id ? null : id)} onSaved={refresh} />
          </Suspense>
        )}

        {view === 'alerts' && (
          <main className="page">
            <div className="page-head"><span className="kicker">Incidents</span><h1>{!data ? 'Loading…' : alerts.length ? `${alerts.length} need attention.` : sum?.no_data_count ? 'No open alerts.' : 'All clear.'}</h1></div>
            <Summary total={sum?.total_transports} ok={sum?.safe_count} warn={sum?.warning_count} crit={sum?.critical_count} none={sum?.no_data_count} kicker={kicker} />
            <Handoff ready={!!data} className="agrid" skeleton={Array.from({ length: 3 }, (_, i) => <AlertSkel key={i} />)}>
              <AnimatePresence initial={false}>
                {alerts.map((a) => (
                  <motion.div key={a.id} variants={handItem} layout exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.18, ease: 'easeIn' } }}>
                    <AlertCard a={a} onAck={ack} onOpen={locate} onDetails={details} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </Handoff>
            {data && alerts.length === 0 && <p className="calm">{!list.length ? 'No open alerts.' : !sum?.no_data_count ? 'No open alerts. Every truck is holding temperature.' : `${sum.no_data_count} of ${list.length} trucks ${sum.no_data_count === 1 ? 'sends' : 'send'} no temperature, so FrostGuard can’t warn you about ${sum.no_data_count === 1 ? 'it' : 'them'}. Install and choose a sensor first.`}</p>}
            <div className="sub-row">
              <h2 className="sub">Resolved</h2>
              {log.length > 0 && <HoldButton tone="danger" label="Hold to delete resolved history" holding="Hold to delete…" done="Deleted" ms={1400} onConfirm={clearLog}>Hold to delete history</HoldButton>}
            </div>
            <div className="table-wrap">
              <table className="log">
                <thead><tr><th>Time</th><th>Vehicle</th><th>Event</th><th>Level</th><th>Responder</th><th>Action</th></tr></thead>
                <tbody>
                  {!data && [0, 1, 2].map((i) => <tr key={i}><td colSpan={6}><Skel style={{ width: '100%', height: 16 }} /></td></tr>)}
                  {log.map((a, i) => (
                    <tr key={a.id + i}><td className="mono">{a.ack_time || a.timestamp}</td><td className="mono">{a.vehicle_id}</td><td>{a.condition}</td><td><span className={`st ${a.alert_level === 'Critical' ? 'crit' : a.alert_level === 'Warning' ? 'warn' : 'ok'}`}><i />{a.alert_level}</span></td><td>{a.responder || '—'}</td><td>{a.action_taken || '—'}</td></tr>
                  ))}
                  {data && !log.length && <tr><td colSpan={6} className="calm">Nothing resolved yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </main>
        )}

        <AnimatePresence>
          {view !== 'live' && sel && fleet?.[sel] && <Detail key={sel} v={fleet[sel]} onClose={() => setSel(null)} onLocate={() => locate(sel)} onEdit={() => setForm({ kind: 'truck', truck: fleet[sel] })}
            onTrip={() => setForm(fleet[sel].trip_id ? { kind: 'trip', truck: fleet[sel] } : { kind: 'trip', start: { vehicle_id: sel, from_hub: fleet[sel].at_hub } })} />}
        </AnimatePresence>
        {form?.kind === 'trip' && <TripForm truck={form.truck} start={form.start} places={places} onClose={() => setForm(null)} onSaved={saved} />}
        {form?.kind === 'truck' && (
          <TruckForm truck={form.truck} start={form.start} places={places} onClose={() => setForm(null)}
            onSaved={(id) => { saved(); setQ(''); setSel(id); }} />
        )}
      </div>
    </MotionConfig>
  );
}
