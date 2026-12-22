import { useEffect, useRef, useState } from 'react';
import { follow } from './nav.js';
import { useFleet, useWarehouses } from './live.js';
import { byUrgency, deg, fullness, isReal, levelOf, placeOf, RANK, siteNote, warmest } from './facts.js';
import { Icon, LoadError, Sample, Skeleton, Status } from './ui.jsx';

const Tally = ({ levels, noun }) => {
  const n = (l) => levels.filter((x) => x === l).length;
  return <p className="tally"><b>{levels.length} {noun}</b><span>{n('ok')} in range</span>{n('warn') > 0 && <span className="alert-t">{n('warn')} warning</span>}{n('crit') > 0 && <span className="alert-t">{n('crit')} critical</span>}</p>;
};

// One column per main menu item, each holding that section's one page.
function Column({ id, title, page, to, on, live, what, tally, sample, heads, rows }) {
  return (
    <section id={id} className={`col ${on ? 'on' : ''}`} aria-labelledby={`${id}-h`}>
      <header><h2 id={`${id}-h`}>{title}</h2><a className="b primary" href={to} onClick={follow(to)}>Open {page}<Icon name="right" size={16} /></a></header>
      <LoadError live={live} what={what} />
      {live.data ? (
        <>
          <div className="col-sum">{tally}{sample && <Sample>{sample}</Sample>}</div>
          <div className="list-h" aria-hidden="true">{heads.map((h) => <span key={h}>{h}</span>)}</div>
          <ul className="rows">
            {rows.map((r) => (
              <li key={r.id}><a href={r.to} onClick={follow(r.to)}>
                <span className="r-main"><b>{r.name}</b><span>{r.note}</span></span>
                <span className="r-num">{r.value}</span>
                <Status level={r.level} />
              </a></li>
            ))}
          </ul>
        </>
      ) : !live.error && <Skeleton rows={8} />}
    </section>
  );
}

export default function Home() {
  const fleet = useFleet(), sites = useWarehouses();
  const trucks = Object.values(fleet.data?.fleet || {}).sort(byUrgency);
  const houses = [...(sites.data?.warehouses || [])].sort((a, b) => RANK[a.level] - RANK[b.level] || a.city.localeCompare(b.city));
  const made = trucks.filter((v) => !isReal(v)).length;

  // The arrows move between the two columns. On small screens they also slide the next one into view.
  const track = useRef(null);
  const [at, setAt] = useState(0);
  const moving = useRef(0);
  const show = (i) => {
    setAt(i); moving.current = Date.now();
    const col = track.current.children[i];
    track.current.scrollTo({ left: col.offsetLeft - track.current.offsetLeft, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    const el = track.current;
    const swiped = () => { if (Date.now() - moving.current > 700 && el.scrollWidth > el.clientWidth + 4) setAt(el.scrollLeft > (el.scrollWidth - el.clientWidth) / 2 ? 1 : 0); };
    el.addEventListener('scroll', swiped, { passive: true });
    return () => el.removeEventListener('scroll', swiped);
  }, []);

  return (
    <main className="page">
      <div className="head">
        <h1>Main dashboard</h1>
        <div className="arrows" role="group" aria-label="Move between columns">
          <button type="button" className="b icon-b" onClick={() => show(0)} disabled={at === 0} aria-label="Show the Fleet column"><Icon name="left" /></button>
          <span aria-live="polite">{at ? 'Warehouse' : 'Fleet'}</span>
          <button type="button" className="b icon-b" onClick={() => show(1)} disabled={at === 1} aria-label="Show the Warehouse column"><Icon name="right" /></button>
        </div>
      </div>
      <div className="cols" ref={track}>
        <Column id="fleet" title="Fleet" page="Live Transportation" to="/fleet" on={at === 0} live={fleet} what="Trucks"
          tally={<Tally levels={trucks.map(levelOf)} noun={trucks.length === 1 ? 'truck' : 'trucks'} />}
          sample={made === 0 ? '' : made === trucks.length ? 'Sample data' : `${made} on sample data`}
          heads={['Truck and location', 'Warmest point', 'Status']} rows={trucks.map((v) => ({ id: v.vehicle_id, to: `/fleet?truck=${encodeURIComponent(v.vehicle_id)}`, name: v.name, note: placeOf(v, fleet.data.hubs), value: deg(warmest(v)), level: levelOf(v) }))} />
        <Column id="warehouse" title="Warehouse" page="Warehouse Dashboard" to="/warehouse" on={at === 1} live={sites} what="Warehouses"
          tally={<Tally levels={houses.map((w) => w.level)} noun={houses.length === 1 ? 'warehouse' : 'warehouses'} />}
          sample={sites.data?.sample_data && 'Sample data'}
          heads={['Warehouse', 'Storage', 'Status']} rows={houses.map((w) => ({ id: w.id, to: `/warehouse/${w.id}`, name: w.city, note: siteNote(w), value: `${fullness(w)}% full`, level: w.level }))} />
      </div>
    </main>
  );
}
