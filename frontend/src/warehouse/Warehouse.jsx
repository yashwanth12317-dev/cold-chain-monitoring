import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Skel } from '../console/motion.jsx';
import { Empty, Summary } from '../console/Parts.jsx';
import { levelOf, sensorState, truckImg } from '../lib/fleet.js';
import WarehouseForm from '../forms/WarehouseForm.jsx';
import RoomChart from './RoomChart.jsx';
import { LEVEL, RANK, deg, problem, rangeText, usePolled, worstRoom } from './data.js';
import './warehouse.css';

const Warehouse3D = lazy(() => import('./Warehouse3D.jsx'));
const idFromPath = () => location.pathname.split('/')[2] || '';

// The page still works (rooms, chart, trucks) on a device that cannot draw 3D.
class Stage3D extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p className="wh-no3d">This device can’t show the 3D view. All readings are listed below.</p> : this.props.children; }
}

const Chip = ({ level }) => <span className={`st ${level}`}><i />{LEVEL[level]}</span>;

function SiteRow({ w, on, onPick }) {
  const bad = worstRoom(w);
  const ref = useRef(null);
  // On phones the list is a sideways strip: bring the open warehouse into view without moving the page.
  useEffect(() => {
    const strip = ref.current.parentElement;
    if (on && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = ref.current.offsetLeft - (strip.clientWidth - ref.current.offsetWidth) / 2;
  }, [on]);
  return (
    <a ref={ref} href={`/warehouse/${w.id}`} className={`wh-site ${w.level} ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onPick(w.id); }}>
      <span className="wh-site-name">{w.city}</span>
      <span className="wh-cells" aria-hidden="true">{w.rooms.map((r) => <i key={r.id} className={r.level} />)}</span>
      <span className="wh-site-note">{bad.level === 'none' ? `${w.rooms.length} rooms, no sensors yet` : bad.level === 'ok' ? `All ${w.rooms.length} rooms in range` : `${bad.name}: ${problem(bad)}`}</span>
    </a>
  );
}

function RoomRow({ r, on, onPick }) {
  // Gauge runs 6° either side of the allowed range.
  const lo = r.min - 6, span = r.max - r.min + 12, pos = (t) => Math.max(1, Math.min(99, ((t - lo) / span) * 100));
  return (
    <button type="button" className={`wh-room ${r.level} ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick(r.id)}>
      <span className="wh-r-name"><b>{r.name}</b><span>{r.stock}</span></span>
      {r.level === 'none' ? <span className="wh-r-none">No sensor installed</span> : <>
      <span className="wh-r-temp">{deg(r.temp)}</span>
      <span className="wh-r-gauge"><span className="wh-g"><i style={{ left: `${pos(r.min)}%`, right: `${100 - pos(r.max)}%` }} /><b style={{ left: `${pos(r.temp)}%` }} /></span><span>{r.level === 'ok' ? rangeText(r) : problem(r)}</span></span>
      <span className="wh-r-fact"><b className={r.door_open ? 'open' : ''}>{r.door_open ? 'Open' : 'Closed'}</b><span>Door</span></span>
      <span className="wh-r-fact"><b>{r.humidity}%</b><span>Humidity</span></span>
      </>}
      <span className="wh-r-fact"><b>{r.pallets_used} / {r.pallets_capacity}</b><span>Pallets</span></span>
      <Chip level={r.level} />
    </button>
  );
}

function Trucks({ title, list, empty, note, add = 'Start trip', onOpen, onAdd, onEdit, onTrip }) {
  return (
    <section className="wh-trucks">
      <div className="wh-t-head"><h3>{title}</h3><button type="button" className="add sm quiet" onClick={onAdd} aria-label={`${add}: ${title}`}>{add}</button></div>
      {list.length === 0 ? <p className="wh-none">{empty}</p> : list.map((v) => (
        <div key={v.vehicle_id} className="wh-t-row">
        <button type="button" className="wh-truck" onClick={() => onOpen(v.vehicle_id)}>
          <img src={truckImg(v)} alt="" loading="lazy" />
          <span><b>{v.name}</b><span className="plate">{v.vehicle_id}</span>{v.trip_id && <span>{v.driver}, {v.product}</span>}</span>
          <span className="wh-t-num"><b className={levelOf(v)}>{v.temp_avg == null ? sensorState(v)?.chip : deg(v.temp_avg)}</b><span>{note(v)}</span></span>
        </button>
        <div className="wh-t-acts">
          {onTrip && <button type="button" className="wh-edit" onClick={() => onTrip(v)} aria-label={`Start trip for ${v.name}`}>Start trip</button>}
          <button type="button" className="wh-edit" onClick={() => onEdit(v)} aria-label={`Edit ${onTrip ? '' : 'trip for '}${v.name}`}>{onTrip ? 'Edit' : 'Edit trip'}</button>
        </div>
        </div>
      ))}
    </section>
  );
}

// The Warehouses view of the dashboard. Truck and trip forms and the truck drawer belong to the Console around it.
export default function Warehouse({ kicker, saves, onForm, onOpen, onSaved }) {
  const { data, refresh } = usePolled('/api/warehouse/state', 5000);
  const [wid, setWid] = useState(idFromPath);
  const [picked, setPicked] = useState(null); // room id, or null for the room that most needs a look
  const [form, setForm] = useState(null); // { site } while the warehouse form is open
  const path = useRef(location.pathname);
  const sites = useMemo(() => [...(data?.warehouses || [])].sort((a, b) => RANK[a.level] - RANK[b.level] || a.city.localeCompare(b.city)), [data]);
  const w = sites.find((s) => s.id === wid) || sites[0];
  const room = w && (w.rooms.find((r) => r.id === picked) || worstRoom(w));
  const count = (level) => (data ? sites.filter((s) => s.level === level).length : undefined);
  const bad = (count('warn') || 0) + (count('crit') || 0), dark = count('none');

  // Keep showing the first warehouse even if another one becomes worse while it is open.
  useEffect(() => { if (!wid && sites[0]) setWid(sites[0].id); }, [wid, sites]);
  useEffect(() => { if (saves) refresh(); }, [saves, refresh]); // a truck or trip was just saved
  useEffect(() => {
    // Closing a truck or a form is also a step back, but it stays at the same warehouse and room.
    const back = () => { if (path.current !== location.pathname) { path.current = location.pathname; setWid(idFromPath()); setPicked(null); } if (!history.state?.form) setForm(null); };
    window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back);
  }, []);
  const show = useCallback((id, how = 'pushState') => { history[how](null, '', id ? `/warehouse/${id}` : '/warehouse'); path.current = location.pathname; setWid(id); setPicked(null); }, []);
  const open = useCallback((id) => show(id), [show]);
  const openForm = (f) => { history.pushState({ ...history.state, form: true }, ''); setForm(f); };
  const closeForm = () => { if (history.state?.form) history.back(); else setForm(null); };
  const trip = (start) => onForm({ kind: 'trip', start }), editTrip = (truck) => onForm({ kind: 'trip', truck });

  return (
    <main className="page">
      <div className="page-head row">
        <div><span className="kicker">Warehouses · {data ? sites.length : '–'} cold {sites.length === 1 ? 'store' : 'stores'}</span><h1>{!data ? 'Loading…' : !sites.length ? 'No warehouses yet.' : bad ? `${bad} of ${sites.length} need a look.` : dark ? `${sites.length} ${sites.length === 1 ? 'warehouse' : 'warehouses'}.` : 'All in range.'}</h1></div>
        <div className="head-acts"><button type="button" className="add" disabled={!data} onClick={() => openForm({})}>Add warehouse</button></div>
      </div>
      {data && !sites.length ? <Empty title="Add your first warehouse" text="A warehouse is where trucks are parked, and where trips start and end." action="Add warehouse" onAction={() => openForm({})} /> : <>
      <Summary what="Warehouses" fine="In range" total={data ? sites.length : undefined} ok={count('ok')} warn={count('warn')} crit={count('crit')} none={dark} kicker={kicker} />
      <div className="wh">
        <nav className="wh-rail" aria-label="Warehouses">
          <div className="wh-sites">
            {data ? sites.map((s) => <SiteRow key={s.id} w={s} on={s.id === w.id} onPick={open} />) : Array.from({ length: 8 }, (_, i) => <Skel key={i} className="wh-site-skel" />)}
          </div>
          {data?.sample_data && <p className="wh-sample"><b>Sample data.</b> Room temperatures, humidity and doors are made up until warehouse sensors are connected.</p>}
          {dark > 0 && <p className="wh-sample"><b>Sensors not installed.</b> These rooms have no sensors yet, so there is no temperature, humidity or door reading to show.</p>}
        </nav>
        <div className="wh-main">
          {!w ? <Skel className="wh-stage" /> : (
            <>
              <section className={`wh-stage ${w.level}`} aria-label={`${w.name}, 3D view`}>
                <div className="wh-title"><h2>{w.city}</h2><p>{w.name}</p></div>
                <div className="wh-fill"><b>{Math.round((w.pallets_used / w.pallets_capacity) * 100)}% full</b><span>{w.pallets_used} of {w.pallets_capacity} pallets</span><button type="button" className="wh-edit solid" onClick={() => openForm({ site: w })}>Edit warehouse</button></div>
                <Stage3D key={w.id}><Suspense fallback={null}><Warehouse3D warehouse={w} selected={room.id} onSelect={setPicked} /></Suspense></Stage3D>
              </section>
              <section className="wh-rooms" aria-label="Rooms">{w.rooms.map((r) => <RoomRow key={r.id} r={r} on={r.id === room.id} onPick={setPicked} />)}</section>
              <div className="wh-low">
                {room.level === 'none' ? <section className="wh-chart"><h3>{room.name} temperature</h3><p className="wh-none">No sensor is installed in this room, so there is no temperature to show. {rangeText(room)}.</p></section> : <RoomChart wid={w.id} room={room} />}
                <div>
                  <Trucks title="Trucks arriving" list={w.trucks.incoming} empty="No trucks are heading here." note={(v) => (v.eta == null ? 'On the road' : v.eta === 'Arrived' ? 'Arrived' : `Arrives in ${v.eta}`)} onOpen={onOpen} onAdd={() => trip({ to_hub: w.id })} onEdit={editTrip} />
                  <Trucks title="Trucks that left here" list={w.trucks.outgoing} empty="No trucks on the road from here." note={(v) => (v.progress == null ? 'On the road' : `${Math.round(v.progress * 100)}% of route done`)} onOpen={onOpen} onAdd={() => trip({ from_hub: w.id })} onEdit={editTrip} />
                  <Trucks title="Trucks parked here" list={w.trucks.parked} empty="No trucks are parked here." note={() => 'No trip'} onOpen={onOpen} add="Add truck" onAdd={() => onForm({ kind: 'truck', start: { at_hub: w.id } })} onEdit={(truck) => onForm({ kind: 'truck', truck })}
                    onTrip={(v) => trip({ vehicle_id: v.vehicle_id, from_hub: w.id })} />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      </>}
      {form && (
        <WarehouseForm sample={data?.sample_data} site={form.site} all={sites} onClose={closeForm}
          onSaved={async (id) => { onSaved(); if (id === w?.id) closeForm(); else setForm(null); await refresh(); if (id !== w?.id) show(id || '', 'replaceState'); }} />
      )}
    </main>
  );
}
