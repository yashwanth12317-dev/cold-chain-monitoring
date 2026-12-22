import Sheet, { Field, send, useForm } from './Sheet.jsx';
import SensorField from './SensorField.jsx';

const COLOUR = '#3b82f6'; // still stored for the classic and 3D pages; a truck keeps the one it has

// Add a truck, or edit `truck`. Only what stays the same between trips; drivers, routes and cargo are in TripForm.
export default function TruckForm({ truck, places, start = {}, canRemove, onClose, onSaved }) {
  const f = useForm({
    vehicle_id: truck?.vehicle_id || '', name: truck?.name || '', route_color: truck?.route_color || COLOUR,
    at_hub: (truck ? truck.at_hub : start.at_hub) || '', sensor_id: truck?.sensor_id || '',
  });
  const save = async () => {
    const r = await send(truck ? 'PUT' : 'POST', truck ? `/api/trucks/${truck.vehicle_id}` : '/api/trucks', f.v);
    onSaved(r.id);
  };
  return (
    <Sheet title={truck ? `Edit ${truck.name}` : 'Add a truck'} form={f} onClose={onClose} onSubmit={save} save={truck ? 'Save changes' : 'Add truck'}
      remove={truck && canRemove && { label: 'remove truck', note: truck.trip_id ? 'Ends its trip and takes this truck off the map and the fleet.' : 'Takes this truck off the map and the fleet.', run: async () => { await send('DELETE', `/api/trucks/${truck.vehicle_id}`); onSaved(null); } }}>
      {!truck && <Field label="Number plate" placeholder="TN-38-CC-181" autoCapitalize="characters" autoComplete="off" autoFocus {...f.bind('vehicle_id')} />}
      <Field label="Truck name" placeholder="Kongu Express 9" {...f.bind('name')} />
      {!truck?.trip_id && (
        <Field as="select" label="Parked at" {...f.bind('at_hub')}>
          {truck && !truck.at_hub ? <option value="">{truck.at_city || 'Current place'}</option> : <option value="" disabled>Choose a warehouse</option>}
          {places.map((p) => <option key={p.id} value={p.id}>{p.city}</option>)}
        </Field>
      )}
      <SensorField form={f} vid={truck?.vehicle_id} />
      {!truck && <p className="fg-note">Add the driver, route and cargo when you start a trip for this truck.</p>}
    </Sheet>
  );
}
