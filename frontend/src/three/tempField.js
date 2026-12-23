// Temperature model for the cargo area.
//
// FrostGuard's sensors measure three points per truck: REAR (T3), MIDDLE (T2) and FRONT (T1).
// Everywhere else the value is ESTIMATED by smooth interpolation along the length of the truck.
// The UI labels every reading either "Measured" (near a sensor) or "Estimated".
// Adding more sensors later only means adding entries to `sensors` below.

export const FLOOR_Y = 1.25;   // top of cargo floor (m above ground)
export const CEIL_Y = 3.6;     // underside of cargo roof
export const HALF_W = 1.1;     // half of the interior width

// A truck's limits decide the status of a reading: see zoneLevel in lib/fleet.js.
// A reading as a number; a missing one is NaN, never 0.
export const num = (t) => (t == null ? NaN : +t);
// The colours below are made for a limit of −18°. For another limit, shift the temperature by this much first.
export const heatShift = (max) => -18 - max;
export const STATUS_HEX = { ok: '#12A36A', warn: '#C98100', crit: '#D92D3F', none: '#8497A8' };
export const STATUS_TEXT = { ok: 'Within the limit', warn: 'Just outside the limit', crit: 'Far outside the limit', none: 'No reading' };

export function sensorLayout(Lb) {
  // Mounting positions (truck-local metres). x runs from the rear door (-) to the front wall (+).
  return [
    { key: 'rear',  code: 'T3', label: 'REAR',   sub: 'Back door zone',     field: 'temp_rear',  pos: [-Lb / 2 + 0.55, 2.85, 1.07], normal: [0, 0, -1] },
    { key: 'mid',   code: 'T2', label: 'MIDDLE', sub: 'Cargo core',         field: 'temp_mid',   pos: [0, 3.56, 0], normal: [0, -1, 0] },
    { key: 'front', code: 'T1', label: 'FRONT',  sub: 'Chiller air outlet', field: 'temp_front', pos: [Lb / 2 - 0.19, 2.5, 0.85], normal: [-1, 0, 0] },
  ];
}

// Interpolated temperature at x (metres). `temps` = {rear, mid, front}; xs = {rear, mid, front}.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function tempAt(x, temps, xs) {
  const { rear, mid, front } = temps;
  if ([rear, mid, front].some((v) => v == null || Number.isNaN(v))) return null;
  if (x <= xs.mid) return rear + (mid - rear) * smooth(xs.rear, xs.mid, x);
  return mid + (front - mid) * smooth(xs.mid, xs.front, x);
}

export function describePoint(p, Lb) {
  const [x, y, z] = p;
  const fromRear = x - (-Lb / 2 + 0.1);
  const h = y - FLOOR_Y;
  const side = Math.abs(z) < 0.3 ? 'centre aisle' : z > 0 ? 'right side' : 'left side';
  const level = h < 0.5 ? 'floor level' : h < 1.4 ? 'mid height' : h < 2.0 ? 'upper level' : 'ceiling level';
  return { fromRear: Math.max(0, fromRear), height: Math.max(0, h), side, level };
}

export function nearestSensor(p, sensors) {
  let best = null;
  for (const s of sensors) {
    const d = Math.hypot(p[0] - s.pos[0], p[1] - s.pos[1], p[2] - s.pos[2]);
    if (!best || d < best.d) best = { s, d };
  }
  return best;
}

// Same colour ramp in JS (for UI) and GLSL (for the heat map).
export function heatRGB(t) {
  const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const cold = [0.2, 0.55, 0.95], safe = [0.07, 0.64, 0.42], warm = [0.96, 0.65, 0.14], hot = [0.85, 0.18, 0.25];
  if (t <= -26) return cold;
  if (t <= -18) return lerp(cold, safe, (t + 26) / 8);
  if (t <= -15) return lerp(safe, warm, (t + 18) / 3);
  if (t <= -10) return lerp(warm, hot, (t + 15) / 5);
  return hot;
}
export const rgbCss = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;

export const HEAT_GLSL = /* glsl */ `
vec3 heatColor(float t){
  vec3 cold = vec3(0.20,0.55,0.95), safe = vec3(0.07,0.64,0.42), warm = vec3(0.96,0.65,0.14), hot = vec3(0.85,0.18,0.25);
  if (t <= -26.0) return cold;
  if (t <= -18.0) return mix(cold, safe, (t + 26.0) / 8.0);
  if (t <= -15.0) return mix(safe, warm, (t + 18.0) / 3.0);
  if (t <= -10.0) return mix(warm, hot, (t + 15.0) / 5.0);
  return hot;
}
float fieldT(float x){
  float a = mix(uT.x, uT.y, smoothstep(uX.x, uX.y, x));
  float b = mix(uT.y, uT.z, smoothstep(uX.y, uX.z, x));
  return x < uX.y ? a : b;
}
`;
