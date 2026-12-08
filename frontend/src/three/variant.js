// Every truck gets its own look and load, derived from its vehicle ID and fleet data,
// so no two trucks in the fleet are identical.
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const PALETTE = ['#0A8FB8', '#1F8A5B', '#6B5CD6', '#C77A00', '#C2364A', '#0B6E8F', '#2E6FD6', '#2A9D8F'];
const CAB = ['#F4F6F8', '#E6ECF1', '#DDE5EC', '#F8F5EE'];
const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export function variantFor(vid, entry = {}) {
  const h = hashStr(vid);
  const r = rng(h);
  const Lb = [5.4, 6.0, 6.6][h % 3];
  const accent = isHex(entry.route_color) ? entry.route_color : PALETTE[h % PALETTE.length];
  const cab = CAB[(h >> 3) % CAB.length];
  const innerLen = Lb - 0.22;
  // Pallet slots: leave ~1.2 m free at the door and room for the evaporator at the front.
  const x0 = -Lb / 2 + 0.1 + 1.2;
  const xMax = Lb / 2 - 0.12 - 0.45;
  const pallets = [];
  for (const side of [-1, 1]) {
    for (let x = x0 + 0.61; x + 0.61 <= xMax; x += 1.22) {
      if (r() < 0.1) continue;                        // occasional empty slot
      pallets.push({ x, z: side * 0.65, layers: 2 + Math.floor(r() * 4), kind: Math.floor(r() * 3), turn: (r() - 0.5) * 0.06 });
    }
  }
  return { vid, Lb, innerLen, accent, cab, pallets, product: entry.product || 'Frozen goods' };
}
