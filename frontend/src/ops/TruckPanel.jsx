import { useMemo, useState } from 'react';
import Chart from './Chart.jsx';
import { useLive } from './live.js';
import { LIMIT, deg, isReal, levelOf, measures, oneProbe, placeOf, towns, warmest } from './facts.js';
import { Bar, Choice, ConfirmButton, Facts, LoadError, Panel, Sample, Skeleton, SourceButton, Status } from './ui.jsx';

const ZONES = [['temp_rear', 'Rear'], ['temp_mid', 'Middle'], ['temp_front', 'Front']];
const ONE = [['temp_mid', 'Cargo']];
const RANGES = [[15, '15 min'], [60, '1 hour'], [360, '6 hours']];

function History({ v }) {
  const [mins, setMins] = useState(15);
  const live = useLive(`/api/telemetry/history?vehicle_id=${encodeURIComponent(v.vehicle_id)}&minutes=${mins}`, 10000);
  const points = useMemo(() => (live.data?.points || []).map((p) => ({ ...p, t: typeof p.t === 'number' ? p.t : Date.parse(p.t) / 1000 })).filter((p) => p.t), [live.data]);
  const sampled = points.filter((p) => p.source !== 'sensor').length;
  return (
    <section>
      <div className="sec-h"><h3>Temperature history</h3><Choice label="Time range" items={RANGES} value={mins} onChange={setMins} /></div>
      <LoadError live={live} what="Temperature history" />
      {points.length > 1 ? <Chart points={points} lines={oneProbe(v) ? ONE : ZONES} limit={LIMIT} /> : live.data ? <p className="empty">There are not enough readings for this time range yet.</p> : !live.error && <Skeleton rows={1} height={246} />}
      {sampled > 0 && points.length > 1 && <p className="hint">{sampled === points.length ? 'This chart shows sample data.' : 'Part of this chart is sample data, from times when the sensor was not sending.'}</p>}
    </section>
  );
}

// Everything about one truck, with the actions for its trip.
export default function TruckPanel({ v, hubs, onClose, onSource, onMap, onEdit, onTrip, onEndTrip }) {
  const unknown = <span className="muted">Not measured by this sensor</span>;
  const [from, to] = towns(v), gone = Math.round((v.progress || 0) * 100);
  return (
    <Panel title={v.name} sub={<span className="sub-line">{v.vehicle_id}<Status level={levelOf(v)} />{isReal(v) ? <span className="live-t">Live sensor</span> : <Sample />}</span>} onClose={onClose}>
      <section>
        <div className="big-t"><b className={levelOf(v) === 'ok' ? '' : 'alert-t'}>{deg(warmest(v))}</b><span>{oneProbe(v) ? 'Cargo temperature' : 'Warmest point in the cargo box'}. Keep below {deg(LIMIT).replace('.0', '')}.</span><SourceButton of={v.name} onClick={onSource} /></div>
        <Facts rows={[
          ...(oneProbe(v) ? [] : ZONES.map(([k, n]) => [n, <span key={k} className={v[k] > LIMIT ? 'alert-t' : ''}>{deg(v[k])}</span>])),
          ['Location', placeOf(v, hubs)],
          ['Speed', measures(v, 'speed_kmh') ? `${Math.round(v.speed_kmh)} km/h` : unknown],
          ['Door', measures(v, 'door_status') ? <span className={v.door_status === 'Open' ? 'alert-t' : ''}>{v.door_status}</span> : unknown],
          ['Humidity', measures(v, 'humidity') ? `${Math.round(v.humidity)}%` : unknown],
          ['Sensor battery', measures(v, 'battery_percent') ? `${Math.round(v.battery_percent)}%` : unknown],
        ]} />
        <div className="acts"><button type="button" className="b" onClick={onMap}>Show on map</button><button type="button" className="b" onClick={onEdit}>Edit truck</button></div>
      </section>
      <History v={v} />
      <section>
        <div className="sec-h"><h3>Trip</h3></div>
        {v.trip_id ? (
          <>
            <p className="route"><b>{from} to {to}</b><span>{v.eta === 'Arrived' ? 'Arrived' : `About ${v.eta} left`}</span></p>
            <Bar value={gone} label={`${gone}% of the route done`} />
            <Facts rows={[['Driver', v.driver], ['Phone', <a href={`tel:${v.driver_phone.replace(/\s/g, '')}`}>{v.driver_phone}</a>], ['Cargo', `${v.product}, ${(+v.cargo_load_kg).toLocaleString('en-IN')} kg`], ['Cargo value', `₹${Math.round(v.cargo_val_inr).toLocaleString('en-IN')}`]]} />
            <div className="acts"><button type="button" className="b" onClick={onTrip}>Edit trip</button><ConfirmButton ask={`End trip and park at ${to}?`} yes="End trip" run={onEndTrip}>End trip</ConfirmButton></div>
          </>
        ) : <><p className="empty">No trip is running. The truck is parked at {v.at_city}.</p><div className="acts"><button type="button" className="b primary" onClick={onTrip}>Start trip</button></div></>}
      </section>
    </Panel>
  );
}
