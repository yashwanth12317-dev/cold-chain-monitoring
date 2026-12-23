import Sheet, { Field, send, useForm } from './Sheet.jsx';
import SensorField from './SensorField.jsx';
import LimitField, { limitValues } from './LimitField.jsx';
import { TRUCK_COLOURS, truckImg } from '../lib/fleet.js';

// Add a truck, or edit `truck`. Only what stays the same between trips; drivers, routes and cargo are in TripForm.
export default function TruckForm({ truck, places, start = {}, onClose, onSaved }) {
  const f = useForm({
    vehicle_id: truck?.vehicle_id || '', name: truck?.name || '', route_color: truck?.route_color || TRUCK_COLOURS[0].hex,
    at_hub: (truck ? truck.at_hub : start.at_hub) || '', sensor_id: truck?.sensor_id || '', ...limitValues(truck),
  });
  const save = async () => {
    const r = await send(truck ? 'PUT' : 'POST', truck ? `/api/trucks/${truck.vehicle_id}` : '/api/trucks', f.v);
    onSaved(r.id);
  };
  return (
    <Sheet title={truck ? `Edit ${truck.name}` : 'Add a truck'} form={f} onClose={onClose} onSubmit={save} save={truck ? 'Save changes' : 'Add truck'}
      remove={truck && { label: 'remove truck', note: truck.trip_id ? 'Ends its trip and takes this truck off the map and the fleet.' : 'Takes this truck off the map and the fleet.', run: async () => { await send('DELETE', `/api/trucks/${truck.vehicle_id}`); onSaved(null); } }}>
      <img className="fg-truck" src={truckImg(f.v)} alt="" />
      <fieldset className="fg-colours"><legend>Stripe colour: <b>{TRUCK_COLOURS.find((c) => c.hex === f.v.route_color)?.name}</b></legend>
        {TRUCK_COLOURS.map((c) => <label key={c.hex} title={c.name}><input type="radio" name="route_color" value={c.hex} checked={f.v.route_color === c.hex} onChange={() => f.set('route_color', c.hex)} aria-label={c.name} /><i style={{ background: c.hex }} /></label>)}
      </fieldset>
      {!truck && <Field label="Number plate" placeholder="TN-38-CC-181" autoCapitalize="characters" autoComplete="off" autoFocus {...f.bind('vehicle_id')} />}
      <Field label="Truck name" placeholder="Kongu Express 9" {...f.bind('name')} />
      {!truck?.trip_id && (
        <Field as="select" label="Parked at" {...f.bind('at_hub')} hint={places.length ? undefined : 'Add a warehouse first, in the Warehouses tab. The truck is parked there.'}>
          {truck && !truck.at_hub ? <option value="">{truck.at_city || 'Current place'}</option> : <option value="" disabled>Choose a warehouse</option>}
          {places.map((p) => <option key={p.id} value={p.id}>{p.city}</option>)}
        </Field>
      )}
      <LimitField form={f} />
      <SensorField form={f} vid={truck?.vehicle_id} />
      {!truck && <p className="fg-note">Add the driver, route and cargo when you start a trip for this truck.</p>}
    </Sheet>
  );
}
