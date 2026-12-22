import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import Chart from './Chart.jsx';
import { follow, go, toast } from './nav.js';
import { useLive, useWarehouses } from './live.js';
import { RANK, deg, fullness, levelOf, rangeText, siteNote, warmest, worstRoom } from './facts.js';
import { Bar, Choice, Icon, LoadError, Sample, Skeleton, SourceButton, Status } from './ui.jsx';
import { RoomSource } from './SourcePanel.jsx';

const WarehouseForm = lazy(() => import('../forms/WarehouseForm.jsx'));
const HOURS = [[1, '1 hour'], [6, '6 hours'], [24, '24 hours']];
const LINES = [['temp', 'Room']];

function RoomHistory({ wid, room }) {
  const [hours, setHours] = useState(6);
  const live = useLive(`/api/warehouse/history?warehouse=${wid}&room=${room.id}&hours=${hours}`, 30000);
  const cold = room.kind === 'frozen' || room.kind === 'blast';
  return (
    <>
      <div className="sec-h"><h3>{room.name} temperature</h3><Choice label="Time range" items={HOURS} value={hours} onChange={setHours} /></div>
      <LoadError live={live} what="Temperature history" />
      {live.data ? <Chart points={live.data.points} lines={LINES} limit={room.max} floor={cold ? undefined : room.min} /> : !live.error && <Skeleton rows={1} height={246} />}
    </>
  );
}

// Trucks that are coming to, leaving from or parked at this warehouse.
function Trucks({ trucks }) {
  const rows = [...trucks.incoming.map((v) => [v, v.eta === 'Arrived' ? 'Arrived' : `Arriving in about ${v.eta}`]), ...trucks.outgoing.map((v) => [v, 'On the way out']), ...trucks.parked.map((v) => [v, 'Parked here'])];
  if (!rows.length) return <p className="empty">No truck is coming, leaving or parked here.</p>;
  return (
    <ul className="rows">{rows.map(([v, note]) => (
      <li key={v.vehicle_id}><a href={`/fleet?truck=${encodeURIComponent(v.vehicle_id)}`} onClick={follow(`/fleet?truck=${encodeURIComponent(v.vehicle_id)}`)}>
        <span className="r-main"><b>{v.name}</b><span>{note}</span></span><span className="r-num">{deg(warmest(v))}</span><Status level={levelOf(v)} /></a></li>
    ))}</ul>
  );
}

// Warehouse has one page: Warehouse Dashboard.
export default function Warehouse({ id, owner }) {
  const live = useWarehouses(), { data, reload } = live;
  const [roomId, setRoomId] = useState(null);
  const [source, setSource] = useState(null);  // room whose sensor details are open
  const [form, setForm] = useState(null);      // { site } while a form is open
  const chart = useRef(null);
  const sites = useMemo(() => [...(data?.warehouses || [])].sort((a, b) => RANK[a.level] - RANK[b.level] || a.city.localeCompare(b.city)), [data]);
  // Without an address, stay on the first one shown even if another becomes worse meanwhile.
  const first = useRef(null);
  if (!first.current && sites[0]) first.current = sites[0].id;
  const w = sites.find((s) => s.id === id) || sites.find((s) => s.id === first.current) || sites[0];
  const room = w && (w.rooms.find((r) => r.id === roomId) || worstRoom(w));
  const sourced = source && w?.rooms.find((r) => r.id === source);

  const pick = (wid) => { setRoomId(null); go(`/warehouse/${wid}`, { keepScroll: true }); };
  const pickRoom = (rid) => {
    if (rid === room.id) toast(`${room.name} is shown in the chart`);
    setRoomId(rid);
    const box = chart.current.getBoundingClientRect();
    if (box.top > innerHeight - 160) chart.current.scrollIntoView({ block: 'end' });
  };

  return (
    <main className="page">
      <div className="head"><h1>Warehouse</h1></div>
      <nav className="tabs" aria-label="Warehouse pages"><a href="/warehouse" aria-current="page" onClick={(e) => { setRoomId(null); follow('/warehouse')(e); }}>Warehouse Dashboard</a></nav>
      <LoadError live={live} what="Warehouses" />
      {!w ? !live.error && <Skeleton rows={8} /> : (
        <div className="split wh">
          <section className="box">
            <div className="sec-h"><h2>Warehouses</h2><span className="acts end"><button type="button" className="b" onClick={() => setForm({})}><Icon name="plus" size={16} />Add warehouse</button></span></div>
            <div className="pick-one"><label htmlFor="wh-pick">Choose a warehouse</label>
              <select id="wh-pick" value={w.id} onChange={(e) => pick(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.city}: {siteNote(s)}</option>)}</select></div>
            <ul className="rows wide-only">
              {sites.map((s) => (
                <li key={s.id} className={s.id === w.id ? 'on' : ''}><button type="button" className="row" aria-pressed={s.id === w.id} onClick={() => pick(s.id)}>
                  <span className="r-main"><b>{s.city}</b><span>{siteNote(s)}</span></span><Status level={s.level} /></button></li>
              ))}
            </ul>
          </section>
          <div className="stack">
            <section className="box">
              <div className="sec-h"><h2>{w.city}</h2><Status level={w.level} />{data.sample_data && <Sample />}<span className="acts end"><button type="button" className="b" onClick={() => setForm({ site: w })}>Edit warehouse</button></span></div>
              <p className="hint">{w.name}. {data.sample_data && 'Temperature, humidity and door readings are sample data, because no warehouse sensors are connected. Pallet numbers are the ones entered under Edit warehouse.'}</p>
              <div className="store"><span><b>Storage used</b>{w.pallets_used} of {w.pallets_capacity} pallets</span><Bar value={fullness(w)} label={`${fullness(w)}% full`} /><b>{fullness(w)}%</b></div>
              <div className="list-h rooms" aria-hidden="true"><span>Room</span><span>Temperature</span><span>Storage</span><span>Door</span><span>Humidity</span><span>Status</span><span>Sensor</span></div>
              <ul className="rows">
                {w.rooms.map((r) => (
                  <li key={r.id} className={r.id === room.id ? 'on' : ''}>
                    <button type="button" className="row room" aria-pressed={r.id === room.id} onClick={() => pickRoom(r.id)}>
                      <span className="r-main"><b>{r.name}</b><span>{r.stock}</span></span>
                      <span className="r-cell r-temp"><b className={r.level === 'ok' ? '' : 'alert-t'}>{deg(r.temp)}</b><span>{rangeText(r)}</span></span>
                      <span className="r-cell r-store"><span>{r.pallets_used} of {r.pallets_capacity} pallets</span><Bar value={fullness(r)} label={`${fullness(r)}% full`} /></span>
                      <span className={`r-cell r-door ${r.door_open ? 'alert-t' : ''}`}><i>Door </i>{r.door_open ? 'Open' : 'Closed'}</span>
                      <span className="r-cell r-hum"><i>Humidity </i>{r.humidity}%</span>
                      <Status level={r.level} />
                    </button>
                    <SourceButton of={r.name} onClick={() => setSource(r.id)} />
                  </li>
                ))}
              </ul>
            </section>
            <section className="box" ref={chart}><RoomHistory key={`${w.id}/${room.id}`} wid={w.id} room={room} /></section>
            <section className="box"><h2>Trucks for {w.city}</h2><Trucks trucks={w.trucks} /></section>
          </div>
        </div>
      )}
      {sourced && <RoomSource w={w} r={sourced} now={data.server_time} onClose={() => setSource(null)} />}
      <Suspense fallback={null}>
        {form && <WarehouseForm site={form.site} all={sites} canRemove={owner} onClose={() => setForm(null)}
          onSaved={async (wid) => { setForm(null); await reload(); toast(wid ? 'Warehouse saved' : 'Warehouse removed'); if (!wid) { first.current = null; if (id) go('/warehouse', { replace: true }); } else if (wid !== w.id) pick(wid); }} />}
      </Suspense>
    </main>
  );
}
