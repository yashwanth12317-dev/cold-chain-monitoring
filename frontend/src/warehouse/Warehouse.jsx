import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Skel } from '../console/motion.jsx';
import { levelOf } from '../lib/fleet.js';
import RoomChart from './RoomChart.jsx';
import { LEVEL, RANK, deg, problem, rangeText, usePolled, worstRoom } from './data.js';
import '../console/console.css';
import './warehouse.css';

const Warehouse3D = lazy(() => import('./Warehouse3D.jsx'));
const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#111"/><path d="M6 26V13l10-6 10 6v13h-4V16H10v10z" fill="#FFD21F"/><path d="M12 19h8v2.5h-8zM12 23.5h8V26h-8z" fill="#fff"/></svg>')}`;
const idFromPath = () => location.pathname.split('/')[2] || '';

// The page still works (rooms, chart, trucks) on a device that cannot draw 3D.
class Stage3D extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p className="wh-no3d">This device can’t show the 3D view. All readings are listed below.</p> : this.props.children; }
}

const Chip = ({ level }) => <span className={`st ${level}`}><i />{LEVEL[level]}</span>;

function Clock() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 1000); return () => clearInterval(i); }, []);
  return <span className="clock mono">{t.toLocaleTimeString('en-GB')}</span>;
}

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
      <span className="wh-site-note">{bad.level === 'ok' ? `All ${w.rooms.length} rooms in range` : `${bad.name}: ${problem(bad)}`}</span>
    </a>
  );
}

function RoomRow({ r, on, onPick }) {
  // Gauge runs 6° either side of the allowed range.
  const lo = r.min - 6, span = r.max - r.min + 12, pos = (t) => Math.max(1, Math.min(99, ((t - lo) / span) * 100));
  return (
    <button type="button" className={`wh-room ${r.level} ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick(r.id)}>
      <span className="wh-r-name"><b>{r.name}</b><span>{r.stock}</span></span>
      <span className="wh-r-temp">{deg(r.temp)}</span>
      <span className="wh-r-gauge"><span className="wh-g"><i style={{ left: `${pos(r.min)}%`, right: `${100 - pos(r.max)}%` }} /><b style={{ left: `${pos(r.temp)}%` }} /></span><span>{r.level === 'ok' ? rangeText(r) : problem(r)}</span></span>
      <span className="wh-r-fact"><b className={r.door_open ? 'open' : ''}>{r.door_open ? 'Open' : 'Closed'}</b><span>Door</span></span>
      <span className="wh-r-fact"><b>{r.humidity}%</b><span>Humidity</span></span>
      <span className="wh-r-fact"><b>{r.pallets_used} / {r.pallets_capacity}</b><span>Pallets</span></span>
      <Chip level={r.level} />
    </button>
  );
}

function Trucks({ title, list, empty, arriving }) {
  return (
    <section className="wh-trucks">
      <h3>{title}</h3>
      {list.length === 0 ? <p className="wh-none">{empty}</p> : list.map((v) => (
        <a key={v.vehicle_id} className="wh-truck" href={`/explorer?v=${encodeURIComponent(v.vehicle_id)}`} target="frostguard-trucks">
          <img src={`/static/app/trucks/${v.vehicle_id}.webp`} alt="" loading="lazy" />
          <span><b>{v.name}</b><span className="plate">{v.vehicle_id}</span><span>{v.product}</span></span>
          <span className="wh-t-num"><b className={levelOf(v)}>{deg(v.temp_avg)}</b><span>{arriving ? `Arrives in ${v.eta}` : `${Math.round(v.progress * 100)}% of route done`}</span></span>
        </a>
      ))}
    </section>
  );
}

export default function Warehouse() {
  const { data, error } = usePolled('/api/warehouse/state', 5000);
  const [wid, setWid] = useState(idFromPath);
  const [picked, setPicked] = useState(null); // room id, or null for the room that most needs a look
  const sites = useMemo(() => [...(data?.warehouses || [])].sort((a, b) => RANK[a.level] - RANK[b.level] || a.city.localeCompare(b.city)), [data]);
  const w = sites.find((s) => s.id === wid) || sites[0];
  const room = w && (w.rooms.find((r) => r.id === picked) || worstRoom(w));
  const bad = sites.filter((s) => s.level !== 'ok').length;

  // Keep showing the first warehouse even if another one becomes worse while it is open.
  useEffect(() => { if (!wid && sites[0]) setWid(sites[0].id); }, [wid, sites]);
  useEffect(() => {
    window.name = 'frostguard-warehouse'; // lets the truck dashboard's link reuse this tab
    document.querySelector('link[rel="icon"]')?.setAttribute('href', ICON);
    const back = () => { setWid(idFromPath()); setPicked(null); };
    window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back);
  }, []);
  useEffect(() => { document.title = w ? `${w.city} warehouse · FrostGuard` : 'FrostGuard Warehouse'; }, [w?.city]);
  const open = useCallback((id) => { history.pushState(null, '', `/warehouse/${id}`); setWid(id); setPicked(null); }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="console wh">
        <header className="bar">
          <a className="logo" href="/warehouse" aria-label="FrostGuard Warehouse home"><span className="flake" aria-hidden="true">❄</span><span>Frost<b>Guard</b> <em>Warehouse</em></span></a>
          <div className="bar-r">
            {error && <span className="live off" role="status"><i />Reconnecting</span>}
            <Clock />
            <a className="wh-link" href="/" target="frostguard-trucks">Trucks</a>
            <a className="wh-link quiet" href="/logout">Sign out</a>
          </div>
        </header>
        <div className="wh-body">
          <nav className="wh-rail" aria-label="Warehouses">
            <h1>{!data ? 'Warehouses' : bad ? `${bad} of ${sites.length} warehouses need a look` : `All ${sites.length} warehouses in range`}</h1>
            <div className="wh-sites">
              {data ? sites.map((s) => <SiteRow key={s.id} w={s} on={s.id === w.id} onPick={open} />) : Array.from({ length: 8 }, (_, i) => <Skel key={i} className="wh-site-skel" />)}
            </div>
            {data?.sample_data && <p className="wh-sample"><b>Sample data.</b> Room readings are made up until warehouse sensors are connected.</p>}
          </nav>
          <main className="wh-main">
            {!w ? <Skel className="wh-stage" /> : (
              <>
                <section className={`wh-stage ${w.level}`} aria-label={`${w.name}, 3D view`}>
                  <div className="wh-title"><h2>{w.city}</h2><p>{w.name}</p></div>
                  <div className="wh-fill"><b>{Math.round((w.pallets_used / w.pallets_capacity) * 100)}% full</b><span>{w.pallets_used} of {w.pallets_capacity} pallets</span></div>
                  <Stage3D key={w.id}><Suspense fallback={null}><Warehouse3D warehouse={w} selected={room.id} onSelect={setPicked} /></Suspense></Stage3D>
                </section>
                <section className="wh-rooms" aria-label="Rooms">{w.rooms.map((r) => <RoomRow key={r.id} r={r} on={r.id === room.id} onPick={setPicked} />)}</section>
                <div className="wh-low">
                  <RoomChart wid={w.id} room={room} />
                  <div>
                    <Trucks title="Trucks arriving" list={w.trucks.incoming} empty="No trucks are heading here." arriving />
                    <Trucks title="Trucks that left here" list={w.trucks.outgoing} empty="No trucks on the road from here." />
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}
