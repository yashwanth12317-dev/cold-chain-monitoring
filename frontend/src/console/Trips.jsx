import { HoldButton, Skel } from './motion.jsx';
import { send } from '../forms/Sheet.jsx';
import { IST, tripTowns, truckImg } from '../lib/fleet.js';

const when = (t) => (t ? new Date(t * 1000).toLocaleString('en-GB', { timeZone: IST, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

// Running trips, trucks that are free for a new one, and trips that have ended.
export default function Trips({ empty, list, past, ready, onStart, onEdit, onOpen, refresh }) {
  const byName = [...list].sort((a, b) => a.name.localeCompare(b.name));
  const running = byName.filter((v) => v.trip_id), parked = byName.filter((v) => !v.trip_id);
  const end = async (v) => { try { await send('POST', `/api/trips/${encodeURIComponent(v.trip_id)}/end`); setTimeout(refresh, 450); return true; } catch (e) { refresh(); return false; } };
  const Truck = ({ v }) => <button type="button" className="tr-truck" onClick={() => onOpen(v.vehicle_id)} aria-label={`Open ${v.name}`}><img src={truckImg(v)} alt="" loading="lazy" /></button>;
  return (
    <main className="page">
      <div className="page-head row tr-head">
        <h1>{!ready ? 'Loading…' : running.length === 1 ? '1 trip running.' : `${running.length || 'No'} trips running.`}</h1>
        <div className="head-acts"><button type="button" className="add" disabled={!list.length} onClick={() => onStart({})}>Start trip</button></div>
      </div>
      {!ready && <Skel style={{ width: '100%', height: 220 }} />}
      {empty}
      {running.length > 0 && (
        <ul className="tr-list">
          {running.map((v) => {
            const [from, to] = tripTowns(v), pct = v.progress == null ? null : Math.round(v.progress * 100);
            return (
              <li key={v.trip_id}>
                <Truck v={v} />
                <div className="tr-main"><b>{from} to {to}</b><span>{v.name} <span className="plate">{v.vehicle_id}</span></span></div>
                <div className="tr-who"><b>{v.driver}</b><span>{v.product}</span></div>
                <div className="tr-go">{pct == null ? <span>{v.gps_seen ? 'Live on the map' : 'No GPS sensor'}</span> : <><span>{v.eta === 'Arrived' ? 'Arrived' : `${v.eta} left`}</span><div className="tc-prog" role="img" aria-label={`${pct}% of route`}><i style={{ width: `${pct}%` }} /></div></>}</div>
                <div className="tr-acts"><button type="button" className="pill" onClick={() => onEdit(v)} aria-label={`Edit trip for ${v.name}`}>Edit</button>
                  <HoldButton tone="danger" label={`Hold to end trip for ${v.name}`} holding="Keep holding…" done="Ended" onConfirm={() => end(v)}>Hold to end trip</HoldButton></div>
              </li>
            );
          })}
        </ul>
      )}
      {parked.length > 0 && (
        <>
          <div className="sub-row"><h2 className="sub">Parked trucks</h2></div>
          <ul className="tr-list park">
            {parked.map((v) => (
              <li key={v.vehicle_id}>
                <Truck v={v} />
                <div className="tr-main"><b>{v.name}</b><span><span className="plate">{v.vehicle_id}</span> {v.route_name}</span></div>
                <div className="tr-acts"><button type="button" className="add sm" onClick={() => onStart({ vehicle_id: v.vehicle_id, from_hub: v.at_hub })} aria-label={`Start trip for ${v.name}`}>Start trip</button></div>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="sub-row"><h2 className="sub">Past trips</h2></div>
      <div className="table-wrap">
        <table className="log">
          <thead><tr><th>Route</th><th>Truck</th><th>Driver</th><th>Cargo</th><th>Started</th><th>Ended</th></tr></thead>
          <tbody>
            {past.map((t) => <tr key={t.id}><td><b>{t.from_city} to {t.to_city}</b></td><td>{t.truck_name}<br /><span className="mono">{t.vehicle_id}</span></td><td>{t.driver}<br /><span className="mono">{t.driver_phone}</span></td><td>{t.product}<br />{t.cargo_load_kg.toLocaleString('en-IN')} kg</td><td>{when(t.started_at)}</td><td>{when(t.ended_at)}</td></tr>)}
            {ready && !past.length && <tr><td colSpan={6} className="calm">No trip has ended yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
