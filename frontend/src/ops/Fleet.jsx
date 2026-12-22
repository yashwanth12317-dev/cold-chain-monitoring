import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { follow, go, toast } from './nav.js';
import { useFleet } from './live.js';
import { LIMIT, byUrgency, deg, isReal, levelOf, placeOf, towns, warmest, when } from './facts.js';
import { Choice, ConfirmButton, Icon, LoadError, Sample, Skeleton, SourceButton, Status } from './ui.jsx';
import TruckPanel from './TruckPanel.jsx';
import { TruckSource } from './SourcePanel.jsx';
import { send } from '../forms/Sheet.jsx';

const MapView = lazy(() => import('./MapView.jsx'));
const TruckForm = lazy(() => import('../forms/TruckForm.jsx'));
const TripForm = lazy(() => import('../forms/TripForm.jsx'));

const alertLevel = (a) => (a.alert_level === 'Critical' ? 'crit' : 'warn');
const alertText = (a) => {
  const t = Math.max(a.temp_front, a.temp_mid, a.temp_rear);
  const what = [t > LIMIT && `${(t - LIMIT).toFixed(1)} °C too warm (${deg(t)})`, a.door_status === 'Open' && 'door open'].filter(Boolean).join(', ');
  const since = when(a.raw_time).replace('Today, ', '');
  return a.ongoing ? `${what[0].toUpperCase()}${what.slice(1)}. Since ${since}.` : `Now back in range. It was ${what} at ${since}.`;
};

function Alerts({ data, onOpen, reload }) {
  const [writing, setWriting] = useState(null); // alert being acknowledged
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [past, setPast] = useState(false);
  const open = [...data.active_alerts].sort((a, b) => b.severity - a.severity), log = data.audit_log;
  const nameOf = (a) => data.fleet[a.vehicle_id]?.name || a.vehicle_id;
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await send('POST', '/api/alerts/acknowledge', { alert_id: writing, action_note: note.trim() || 'No note' }); await reload(); setWriting(null); setNote(''); toast('Alert acknowledged'); } catch (x) { toast(x.message); } finally { setBusy(false); }
  };
  return (
    <section className="box">
      <div className="sec-h"><h2>Alerts</h2>{log.length > 0 && <button type="button" className="b" aria-expanded={past} onClick={() => setPast((p) => !p)}>{past ? 'Hide' : 'Show'} acknowledged ({log.length})</button>}</div>
      {open.length === 0 && <p className="empty">No open alerts.</p>}
      <ul className="alerts">
        {open.map((a) => (
          <li key={a.id}>
            <Status level={alertLevel(a)} />
            <span className="r-main"><b>{nameOf(a)}</b><span>{alertText(a)}</span></span>
            <span className="acts"><button type="button" className="b" onClick={() => onOpen(a.vehicle_id)}>View truck</button>{writing !== a.id && <button type="button" className="b" onClick={() => { setWriting(a.id); setNote(''); }}>Acknowledge</button>}</span>
            {writing === a.id && <form onSubmit={save}><input value={note} maxLength={200} autoFocus onChange={(e) => setNote(e.target.value)} placeholder="What did you do? (optional)" aria-label="What did you do?" /><button type="submit" className="b primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="b" onClick={() => setWriting(null)}>Cancel</button></form>}
          </li>
        ))}
      </ul>
      {past && log.length > 0 && (
        <>
          <div className="scroll-x"><table><thead><tr><th>Acknowledged</th><th>Truck</th><th>Level</th><th>By</th><th>Note</th></tr></thead>
            <tbody>{log.map((a) => <tr key={a.id}><td>{when(a.ack_at)}</td><td>{nameOf(a)}</td><td>{alertLevel(a) === 'crit' ? 'Critical' : 'Warning'}</td><td>{a.responder}</td><td>{a.action_taken}</td></tr>)}</tbody></table></div>
          <div className="acts"><ConfirmButton ask="Delete all acknowledged alerts?" yes="Delete" run={async () => { await send('POST', '/api/alerts/history/clear'); await reload(); toast('Acknowledged alerts deleted'); }}>Delete list</ConfirmButton></div>
        </>
      )}
    </section>
  );
}

// Fleet has one page: Live Transportation.
export default function Fleet({ picked, owner }) {
  const live = useFleet(), { data, reload } = live;
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [source, setSource] = useState(null);  // truck whose sensor details are open
  const [focus, setFocus] = useState(null);    // truck shown on the map
  const [form, setForm] = useState(null);      // { kind: 'truck' | 'trip', truck, start }
  const mapBox = useRef(null);

  const all = useMemo(() => Object.values(data?.fleet || {}).sort(byUrgency), [data]);
  const count = (l) => all.filter((v) => levelOf(v) === l).length;
  const text = q.trim().toLowerCase();
  const shown = all.filter((v) => (filter === 'all' || levelOf(v) === filter) && (!text || [v.name, v.vehicle_id, v.driver, v.route_name, v.product].some((x) => (x || '').toLowerCase().includes(text))));
  const places = useMemo(() => Object.entries(data?.hubs || {}).map(([id, h]) => ({ id, city: h.city })).sort((a, b) => a.city.localeCompare(b.city)), [data]);

  const open = (id) => go(`/fleet?truck=${encodeURIComponent(id)}`, { replace: true, keepScroll: true });
  const close = () => go('/fleet', { replace: true, keepScroll: true });
  const showOnMap = (id) => { setSource(null); if (picked) close(); setFocus({ id }); mapBox.current?.scrollIntoView({ block: 'center' }); };
  const reset = (e) => { setFilter('all'); setQ(''); setFocus(null); follow('/fleet')(e); };
  const startTrip = (v) => setForm({ kind: 'trip', start: v ? { vehicle_id: v.vehicle_id, from_hub: v.at_hub } : {} });
  const saved = (text) => { setForm(null); reload(); toast(text); };
  const truck = picked && data?.fleet[picked], sourced = source && data?.fleet[source];
  const made = all.filter((v) => !isReal(v)).length;

  return (
    <main className="page">
      <div className="head"><h1>Fleet</h1></div>
      <nav className="tabs" aria-label="Fleet pages"><a href="/fleet" aria-current="page" onClick={reset}>Live Transportation</a></nav>
      <LoadError live={live} what="Trucks" />
      {!data ? !live.error && <Skeleton rows={8} /> : (
        <>
          <Alerts data={data} onOpen={open} reload={reload} />
          <section className="box">
            <div className="sec-h"><h2>Trucks</h2>{made > 0 && <Sample>{made === all.length ? 'Sample data' : `${made} of ${all.length} on sample data`}</Sample>}
              <span className="acts end"><button type="button" className="b" onClick={() => startTrip()}>Start trip</button><button type="button" className="b primary" onClick={() => setForm({ kind: 'truck' })}><Icon name="plus" size={16} />Add truck</button></span></div>
            <div className="tools">
              <Choice label="Show trucks" value={filter} onChange={setFilter} items={[['all', `All ${all.length}`], ['ok', `In range ${count('ok')}`], ['warn', `Warning ${count('warn')}`], ['crit', `Critical ${count('crit')}`]]} />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a truck, driver or cargo" aria-label="Find a truck, driver or cargo" />
            </div>
            <div className="split">
              <div>
                <div className="list-h" aria-hidden="true"><span>Truck and location</span><span>Warmest point</span><span>Status</span><span>Sensor</span></div>
                <ul className="rows">
                  {shown.map((v) => (
                    <li key={v.vehicle_id} className={focus?.id === v.vehicle_id ? 'on' : ''}>
                      <button type="button" className="row" onClick={() => open(v.vehicle_id)}>
                        <span className="r-main"><b>{v.name}</b><span>{placeOf(v, data.hubs)}{v.trip_id && `, going to ${towns(v)[1]}`}</span></span>
                        <span className="r-num">{deg(warmest(v))}</span>
                        <Status level={levelOf(v)} />
                      </button>
                      <SourceButton of={v.name} onClick={() => setSource(v.vehicle_id)} />
                    </li>
                  ))}
                </ul>
                {shown.length === 0 && <div className="empty">No truck matches. <button type="button" className="b" onClick={() => { setFilter('all'); setQ(''); }}>Show all trucks</button></div>}
              </div>
              <div ref={mapBox}><Suspense fallback={<Skeleton rows={1} height={460} />}><MapView fleet={data.fleet} hubs={data.hubs} geoKey={data.geoapify_api_key} focus={focus} onOpen={open} /></Suspense></div>
            </div>
          </section>
          <section className="box">
            <h2>Past trips</h2>
            {data.past_trips.length === 0 ? <p className="empty">No trip has ended yet.</p> : (
              <div className="scroll-x"><table><thead><tr><th>Route</th><th>Truck</th><th>Driver</th><th>Cargo</th><th>Started</th><th>Ended</th></tr></thead>
                <tbody>{data.past_trips.map((t) => <tr key={t.id}><td>{t.from_city} to {t.to_city}</td><td>{t.truck_name}</td><td>{t.driver}</td><td>{t.product}, {t.cargo_load_kg.toLocaleString('en-IN')} kg</td><td>{when(t.started_at)}</td><td>{when(t.ended_at)}</td></tr>)}</tbody></table></div>
            )}
          </section>
        </>
      )}
      {picked && data && !truck && <div className="problem" role="alert"><div><b>That truck is no longer in the fleet</b></div><button type="button" className="b" onClick={close}>Close</button></div>}
      {truck && <TruckPanel key={truck.vehicle_id} v={truck} hubs={data.hubs} onClose={close} onSource={() => setSource(truck.vehicle_id)} onMap={() => showOnMap(truck.vehicle_id)}
        onEdit={() => setForm({ kind: 'truck', truck })} onTrip={() => (truck.trip_id ? setForm({ kind: 'trip', truck }) : startTrip(truck))}
        onEndTrip={async () => { await send('POST', `/api/trips/${encodeURIComponent(truck.trip_id)}/end`); await reload(); toast('Trip ended'); }} />}
      {sourced && <TruckSource v={sourced} hubs={data.hubs} now={data.server_time} onClose={() => setSource(null)} onMap={() => showOnMap(sourced.vehicle_id)} onChoose={() => { setSource(null); setForm({ kind: 'truck', truck: sourced }); }} />}
      <Suspense fallback={null}>
        {form?.kind === 'truck' && <TruckForm truck={form.truck} places={places} canRemove={owner} onClose={() => setForm(null)} onSaved={(id) => { if (!id && picked) close(); saved(id ? 'Truck saved' : 'Truck removed'); }} />}
        {form?.kind === 'trip' && <TripForm truck={form.truck} start={form.start} places={places} onClose={() => setForm(null)} onSaved={(id) => saved(!id ? 'Trip ended' : form.truck ? 'Trip saved' : 'Trip started')} />}
      </Suspense>
    </main>
  );
}
