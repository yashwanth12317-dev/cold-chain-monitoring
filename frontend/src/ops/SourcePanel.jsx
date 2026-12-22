import { useState } from 'react';
import { coords, deg, isReal, measures, placeOf, warmest, when } from './facts.js';
import { Facts, Panel, Sample } from './ui.jsx';

// Where a truck's readings come from.
export function TruckSource({ v, hubs, now, onClose, onChoose, onMap }) {
  const real = isReal(v), seen = v.sensor_last_seen;
  const gps = real && measures(v, 'gps');
  return (
    <Panel small title="Sensor details" sub={real ? <span className="live-t">Live sensor</span> : <Sample />} onClose={onClose}>
      <Facts rows={[
        ['Name', `${v.name}, cargo box`],
        ['Sensor ID', v.sensor_id || 'No sensor chosen'],
        ['Last reading', real ? `${deg(warmest(v))}, ${when(seen)}` : seen ? `${deg(v.sensor_last_temp)}, ${when(seen)}` : 'None received from a sensor yet'],
        !real && ['Shown now', `${deg(warmest(v))}, sample value from ${when(now)}`],
        ['Location', <>{placeOf(v, hubs)}<br />{coords(v.gps_lat, v.gps_lng)}, {gps ? 'from the sensor’s GPS' : 'estimated'}</>],
      ]} />
      {!real && <p className="hint">{seen ? 'This sensor has stopped sending, so the truck shows sample data until it sends again.' : 'The truck shows sample data until its sensor sends a reading.'}</p>}
      <div className="acts"><button type="button" className="b primary" onClick={onChoose}>Choose sensor</button><button type="button" className="b" onClick={onMap}>Show on map</button></div>
    </Panel>
  );
}

// Rooms have no sensors yet, and connecting one is not built. Say so plainly.
export function RoomSource({ w, r, now, onClose }) {
  const [soon, setSoon] = useState(false);
  return (
    <Panel small title="Sensor details" sub={<Sample />} onClose={onClose}>
      <Facts rows={[
        ['Name', `${r.name}, ${w.city}`],
        ['Sensor ID', 'No sensor installed'],
        ['Last reading', 'None received from a sensor yet'],
        ['Shown now', `${deg(r.temp)}, sample value from ${when(now)}`],
        ['Location', <>{w.name}<br />{coords(w.lat, w.lng)}</>],
      ]} />
      <div className="acts"><button type="button" className="b" onClick={() => setSoon(true)}>Connect a sensor</button></div>
      {soon && <p className="notice" role="status"><b>Coming soon.</b> Warehouse sensors can’t be connected yet. Trucks can already use real sensors.</p>}
    </Panel>
  );
}
