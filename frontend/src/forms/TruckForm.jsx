import Sheet, { Field, send, useForm } from './Sheet.jsx';
import { TRUCK_COLOURS, truckImg } from '../lib/fleet.js';

const FIELDS = ['name', 'driver', 'driver_phone', 'product', 'cargo_load_kg', 'cargo_val_inr'];
// A built-in truck can run to a town that is not one of the warehouses; its name is in the route text.
const town = (truck, end) => { const p = (truck.route_name || '').replace(/\(.*\)/, '').split('->').map((s) => s.trim()); return (end ? p[p.length - 1] : p[0]) || 'Current place'; };

// Add a truck, or edit `truck`. `places` lists the warehouses a trip can start or end at.
export default function TruckForm({ truck, places, start = {}, canRemove, onClose, onSaved }) {
  const f = useForm({
    vehicle_id: truck?.vehicle_id || '', route_color: truck?.route_color || TRUCK_COLOURS[0].hex,
    from_hub: truck ? truck.from_hub || '' : start.from_hub || '', to_hub: truck ? truck.to_hub || '' : start.to_hub || '',
    ...Object.fromEntries(FIELDS.map((k) => [k, truck?.[k] ?? ''])),
  });
  const save = async () => {
    const r = await send(truck ? 'PUT' : 'POST', truck ? `/api/trucks/${truck.vehicle_id}` : '/api/trucks', f.v);
    onSaved(r.id);
  };
  const place = ({ k, label, end }) => (
    <Field as="select" label={label} {...f.bind(k)}>
      {truck && !truck[k] ? <option value="">{town(truck, end)}</option> : <option value="" disabled>Choose a warehouse</option>}
      {places.map((p) => <option key={p.id} value={p.id}>{p.city}</option>)}
    </Field>
  );
  return (
    <Sheet title={truck ? `Edit ${truck.name}` : 'Add a truck'} form={f} onClose={onClose} onSubmit={save} save={truck ? 'Save changes' : 'Add truck'}
      remove={truck && canRemove && { label: 'remove truck', note: 'Takes this truck off the map, the fleet and its warehouses.', run: async () => { await send('DELETE', `/api/trucks/${truck.vehicle_id}`); onSaved(null); } }}>
      <img className="fg-truck" src={truckImg(f.v)} alt="" />
      <fieldset className="fg-colours"><legend>Stripe colour</legend>
        {TRUCK_COLOURS.map((c) => <label key={c.hex} title={c.name}><input type="radio" name="route_color" value={c.hex} checked={f.v.route_color === c.hex} onChange={() => f.set('route_color', c.hex)} aria-label={c.name} /><i style={{ background: c.hex }} /></label>)}
      </fieldset>
      {!truck && <Field label="Number plate" placeholder="TN-38-CC-181" autoCapitalize="characters" autoComplete="off" autoFocus hint="A sensor sends its readings using this number." {...f.bind('vehicle_id')} />}
      <Field label="Truck name" placeholder="Kongu Express 9" {...f.bind('name')} />
      <div className="fg-2">
        <Field label="Driver’s name" autoComplete="off" {...f.bind('driver')} />
        <Field label="Driver’s phone" type="tel" autoComplete="off" placeholder="+91 98422 71045" {...f.bind('driver_phone')} />
      </div>
      <div className="fg-2">{place({ k: 'from_hub', label: 'Trip starts at' })}{place({ k: 'to_hub', label: 'Trip ends at', end: true })}</div>
      <Field label="Cargo" placeholder="Ice cream pints" {...f.bind('product')} />
      <div className="fg-2">
        <Field label="Load (kg)" type="number" inputMode="numeric" min="0" {...f.bind('cargo_load_kg')} />
        <Field label="Cargo value (₹)" type="number" inputMode="numeric" min="0" {...f.bind('cargo_val_inr')} />
      </div>
      {!truck && <p className="fg-note"><b>Sample data.</b> Its position and temperature are simulated until a sensor with this number plate sends readings.</p>}
    </Sheet>
  );
}
