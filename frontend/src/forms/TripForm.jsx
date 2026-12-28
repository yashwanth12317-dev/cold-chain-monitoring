import { useEffect, useState } from 'react';
import Sheet, { Field, send, useForm } from './Sheet.jsx';
import LimitField, { limitValues } from './LimitField.jsx';
import { tripTowns } from '../lib/fleet.js';

const FIELDS = ['driver', 'driver_phone', 'product', 'cargo_load_kg', 'cargo_val_inr'];
const byName = (a, b) => a.name.localeCompare(b.name);

// Start a trip, or edit the running trip of `truck`. `start` can fill in the truck and either end of the route.
export default function TripForm({ truck, places, start = {}, onClose, onSaved }) {
  const [trucks, setTrucks] = useState(null);
  const f = useForm({
    vehicle_id: truck?.vehicle_id || start.vehicle_id || '',
    from_hub: truck ? truck.from_hub || '' : start.from_hub || '', to_hub: truck ? truck.to_hub || '' : start.to_hub || '',
    ...Object.fromEntries(FIELDS.map((k) => [k, truck?.[k] ?? ''])), ...limitValues(truck),
  });
  useEffect(() => {
    if (!truck) send('GET', '/api/fleet/state').then((j) => setTrucks(Object.values(j.fleet).sort(byName))).catch(() => setTrucks([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const free = trucks?.filter((v) => !v.trip_id) || [], busy = trucks?.filter((v) => v.trip_id) || [];
  const pick = (e) => {
    f.set('vehicle_id', e.target.value);
    const v = free.find((x) => x.vehicle_id === e.target.value);
    if (v?.at_hub) f.set('from_hub', v.at_hub);
    Object.entries(limitValues(v)).forEach(([k, val]) => f.set(k, val));
  };
  const save = async () => { const r = await send(truck ? 'PUT' : 'POST', truck ? `/api/trips/${encodeURIComponent(truck.trip_id)}` : '/api/trips', f.v); onSaved(r.id); };
  const moved = truck && (f.v.from_hub !== (truck.from_hub || '') || f.v.to_hub !== (truck.to_hub || ''));
  const place = (k, label, town) => (
    <Field as="select" label={label} {...f.bind(k)}>
      {truck && !truck[k] ? <option value="">{town}</option> : <option value="" disabled>Choose a warehouse</option>}
      {places.map((p) => <option key={p.id} value={p.id}>{p.city}</option>)}
    </Field>
  );
  const [from, to] = truck ? tripTowns(truck) : [];
  return (
    <Sheet title={truck ? `Edit trip for ${truck.name}` : 'Start a trip'} form={f} onClose={onClose} onSubmit={save} save={truck ? 'Save changes' : 'Start trip'}
      remove={truck && { label: 'end trip', done: 'Ended', note: `Parks the truck at ${to} and keeps the trip under past trips.`, run: async () => { await send('POST', `/api/trips/${encodeURIComponent(truck.trip_id)}/end`); onSaved(null); } }}>
      {!truck && (
        <Field as="select" label="Truck" {...f.bind('vehicle_id')} onChange={pick} hint={trucks && !free.length ? 'Every truck is on a trip. End a trip or add a truck first.' : undefined}>
          <option value="" disabled>{trucks ? 'Choose a parked truck' : 'Loading trucks'}</option>
          {free.map((v) => <option key={v.vehicle_id} value={v.vehicle_id}>{v.name}, {v.vehicle_id} (at {v.at_city})</option>)}
          {busy.length > 0 && <optgroup label="Already on a trip">{busy.map((v) => <option key={v.vehicle_id} value={v.vehicle_id} disabled>{v.name}, {v.vehicle_id}</option>)}</optgroup>}
        </Field>
      )}
      <div className="fg-2">{place('from_hub', 'From', from)}{place('to_hub', 'To', to)}</div>
      {moved && <p className="fg-note">A new route starts the trip again from its first place.</p>}
      <div className="fg-2">
        <Field label="Driver’s name" autoComplete="off" {...f.bind('driver')} />
        <Field label="Driver’s phone" type="tel" autoComplete="off" placeholder="+91 98422 71045" {...f.bind('driver_phone')} />
      </div>
      <Field label="Cargo" placeholder="Ice cream pints" {...f.bind('product')} />
      <LimitField key={f.v.vehicle_id} form={f} />
      <div className="fg-2">
        <Field label="Load (kg)" type="number" inputMode="numeric" min="0" {...f.bind('cargo_load_kg')} />
        <Field label="Cargo value (₹)" type="number" inputMode="numeric" min="0" {...f.bind('cargo_val_inr')} />
      </div>
      {!truck && <p className="fg-note">The trip starts now. The truck’s place on the map is estimated from the time, unless its sensor sends GPS.</p>}
    </Sheet>
  );
}
