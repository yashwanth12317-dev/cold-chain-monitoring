import { lazy, Suspense } from 'react';
import Sheet, { Field, send, useForm } from './Sheet.jsx';

const PlacePicker = lazy(() => import('./PlacePicker.jsx'));
const KINDS = [['frozen', 'Frozen store (below −18°)'], ['blast', 'Blast freezer (below −28°)'], ['chiller', 'Chiller (1° to 8°)'], ['dock', 'Loading dock (0° to 12°)']];
const PLAIN = { frozen: 'Frozen store', blast: 'Blast freezer', chiller: 'Chiller', dock: 'Loading dock' };
let n = 0;
const blank = (kind) => ({ key: `new-${n++}`, kind, name: PLAIN[kind], stock: kind === 'dock' ? 'Goods in and out' : '', pallets_used: 0, pallets_capacity: kind === 'dock' ? 16 : 60 });

// Add a warehouse, or edit `site`, including its rooms and how full they are.
export default function WarehouseForm({ site, all, sample, onClose, onSaved }) {
  const f = useForm({
    city: site?.city || '', name: site?.name || '', lat: '', lng: '',
    rooms: site ? site.rooms.map((r) => ({ key: r.id, id: r.id, kind: r.kind, name: r.name, stock: r.stock, pallets_used: r.pallets_used, pallets_capacity: r.pallets_capacity })) : [blank('frozen'), blank('chiller'), blank('dock')],
  });
  const { rooms } = f.v;
  const edit = (key, k, val) => f.set('rooms', (list) => list.map((r) => (r.key !== key ? r
    // Renames the room with its type, unless someone already gave it its own name.
    : k === 'kind' && r.name === PLAIN[r.kind] ? { ...r, kind: val, name: PLAIN[val] } : { ...r, [k]: val })));
  const save = async () => {
    const r = await send(site ? 'PUT' : 'POST', site ? `/api/warehouses/${site.id}` : '/api/warehouses', f.v);
    onSaved(r.id);
  };
  return (
    <Sheet title={site ? `Edit ${site.city} warehouse` : 'Add a warehouse'} form={f} onClose={onClose} onSubmit={save} save={site ? 'Save changes' : 'Add warehouse'}
      remove={site && { label: 'remove warehouse', note: 'Takes this warehouse and its rooms off the site.', run: async () => { await send('DELETE', `/api/warehouses/${site.id}`); onSaved(null); } }}>
      <div className="fg-2">
        <Field label="Place" placeholder="Hosur" autoFocus={!site} {...f.bind('city')} />
        <Field label="Full name" placeholder="Hosur Cold Store" {...f.bind('name')} />
      </div>
      {!site && (
        <>
          <h3>Where is it?</h3>
          <p className="fg-lead">Click the map, or type the position. It can’t be moved later, because truck routes end there.</p>
          <Suspense fallback={<div className="fg-map" />}><PlacePicker lat={f.v.lat} lng={f.v.lng} near={all} onPick={(lat, lng) => { f.set('lat', lat); f.set('lng', lng); }} /></Suspense>
          <div className="fg-2">
            <Field label="Latitude" inputMode="decimal" placeholder="12.7409" {...f.bind('lat')} />
            <Field label="Longitude" inputMode="decimal" placeholder="77.8253" {...f.bind('lng')} />
          </div>
        </>
      )}
      <h3>Rooms</h3>
      {f.err?.field === 'rooms' && <div className="fg-inline" role="alert">{f.err.message}</div>}
      <div className="fg-rooms">
        {rooms.map((r, i) => {
          const bind = (k) => ({ name: `rooms.${i}.${k}`, value: r[k], onChange: (e) => edit(r.key, k, e.target.value), error: f.err?.field === `rooms.${i}.${k}` ? f.err.message : '' });
          return (
            <fieldset key={r.key} aria-label={r.name || `Room ${i + 1}`}>
              <div className="fg-2"><Field as="select" label="Type" {...bind('kind')}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Field><Field label="Room name" {...bind('name')} /></div>
              <Field label="What it stores" placeholder="Ice cream pints" {...bind('stock')} />
              <div className="fg-2"><Field label="Pallets inside" type="number" inputMode="numeric" min="0" {...bind('pallets_used')} /><Field label="Space for (pallets)" type="number" inputMode="numeric" min="1" {...bind('pallets_capacity')} /></div>
              {rooms.length > 1 && <button type="button" className="fg-text" onClick={() => f.set('rooms', (l) => l.filter((x) => x.key !== r.key))}>Remove {r.name || 'this room'}</button>}
            </fieldset>
          );
        })}
      </div>
      {rooms.length < 8 && <button type="button" className="pill wide" onClick={() => f.set('rooms', (l) => [...l, blank('frozen')])}>Add a room</button>}
      <p className="fg-note">{sample ? <><b>Sample data.</b> Temperature, humidity and door readings for rooms are made up until sensors are connected.</> : <><b>No sensors yet.</b> Rooms show no temperature, humidity or door until a sensor is installed.</>} Pallet numbers are what you enter here.</p>
    </Sheet>
  );
}
