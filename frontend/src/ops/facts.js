// Turns the server's numbers into the words and levels shown on the pages.
export const LIMIT = -18; // frozen cargo must stay below this
export const LEVEL = { ok: 'In range', warn: 'Warning', crit: 'Critical' };
export const RANK = { crit: 0, warn: 1, ok: 2 };

export const deg = (t) => (Number.isFinite(t) ? `${t.toFixed(1).replace('-', '−')} °C` : 'No reading');
export const whole = (t) => `${Math.round(t)}`.replace('-', '−');
export const clock = (sec, seconds = false) => new Date(sec * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(seconds && { second: '2-digit' }) });
export const when = (sec) => {
  if (!sec) return 'Not recorded';
  const d = new Date(sec * 1000), today = d.toDateString() === new Date().toDateString();
  return `${today ? 'Today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${clock(sec)}`;
};

/* ---- trucks */
export const levelOf = (v) => (v.alert_level === 'Critical' ? 'crit' : v.alert_level === 'Warning' ? 'warn' : 'ok');
export const isReal = (v) => v.data_source === 'sensor';
// A real sensor may measure only some things. Everything else must not be shown as if it were real.
export const measures = (v, field) => !isReal(v) || (v.sensor_fields || []).includes(field);
export const oneProbe = (v) => isReal(v) && (v.sensor_fields || []).includes('temperature');
export const warmest = (v) => Math.max(v.temp_front, v.temp_mid, v.temp_rear);
export const towns = (v) => { const p = (v.route_name || '').replace(/\(.*\)/, '').split('->').map((s) => s.trim()); return [p[0], p[p.length - 1]]; };
export const byUrgency = (a, b) => RANK[levelOf(a)] - RANK[levelOf(b)] || a.name.localeCompare(b.name);

export function placeOf(v, hubs) {
  const lat = v.gps_lat, lng = v.gps_lng;
  const near = Object.values(hubs || {}).map((h) => ({ city: h.city, km: 111.2 * Math.hypot(h.lat - lat, (h.lng - lng) * Math.cos((lat * Math.PI) / 180)) })).sort((a, b) => a.km - b.km)[0];
  if (!near) return coords(lat, lng);
  if (near.km < 3) return v.trip_id ? `In ${near.city}` : `Parked at ${near.city}`;
  return `${Math.round(near.km)} km from ${near.city}`;
}
export const coords = (lat, lng) => `${(+lat).toFixed(4)}, ${(+lng).toFixed(4)}`;

/* ---- warehouse rooms */
export const rangeText = (r) => (r.kind === 'frozen' || r.kind === 'blast' ? `Below ${whole(r.max)} °C` : `${whole(r.min)} to ${whole(r.max)} °C`);
export const worstRoom = (w) => [...w.rooms].sort((a, b) => RANK[a.level] - RANK[b.level] || b.off_by - a.off_by)[0];
export const roomProblem = (r) => `${r.name} is ${r.off_by.toFixed(1)} °C too ${r.temp > r.max ? 'warm' : 'cold'}`;
export const siteNote = (w) => (w.level === 'ok' ? `All ${w.rooms.length} rooms in range` : roomProblem(worstRoom(w)));
export const fullness = (o) => Math.round((o.pallets_used / o.pallets_capacity) * 100);
