import * as THREE from 'three';

const FONT = '"Inter","Helvetica Neue",Arial,sans-serif';
const MONO = '"JetBrains Mono","SFMono-Regular",Menlo,Consolas,monospace';

function make(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function snowflake(g, cx, cy, r, color, lw) {
  g.save(); g.strokeStyle = color; g.lineWidth = lw; g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    g.save(); g.translate(cx, cy); g.rotate((i * Math.PI) / 3);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r); g.moveTo(0, -r * 0.55); g.lineTo(r * 0.22, -r * 0.8); g.moveTo(0, -r * 0.55); g.lineTo(-r * 0.22, -r * 0.8); g.stroke(); g.restore();
  }
  g.restore();
}

// Side of the cargo box: clean white fibreglass panel with livery and the vehicle number.
export function sideTexture({ vid, accent, Lb, frontOnRight, weathered = false }) {
  const W = 2048, H = Math.round((2048 * 2.35) / Lb);
  return make(W, H, (g, w, h) => {
    g.fillStyle = '#f5f8fa'; g.fillRect(0, 0, w, h);
    // panel seams every 1.2 m
    g.strokeStyle = 'rgba(120,140,155,.28)'; g.lineWidth = 2;
    const step = (w / Lb) * 1.2;
    for (let x = step; x < w; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    // lower accent band + thin white line
    g.fillStyle = accent; g.fillRect(0, h * 0.86, w, h * 0.14);
    g.fillStyle = '#fff'; g.fillRect(0, h * 0.845, w, h * 0.012);
    g.fillStyle = accent; g.fillRect(0, 0, w, h * 0.018);
    // brand block near the front, vehicle number toward the rear
    const front = frontOnRight ? 0.76 : 0.24;
    const rear = frontOnRight ? 0.28 : 0.72;
    snowflake(g, w * front - w * 0.115, h * 0.36, h * 0.12, accent, h * 0.014);
    g.fillStyle = '#0B1A2E'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.font = `800 ${h * 0.14}px ${FONT}`; g.fillText('FrostGuard', w * front - w * 0.075, h * 0.34);
    g.fillStyle = '#4A6078'; g.font = `600 ${h * 0.05}px ${FONT}`;
    g.fillText('REEFER · COLD CHAIN · −18 °C', w * front - w * 0.073, h * 0.50);
    g.textAlign = 'center'; g.fillStyle = '#0B1A2E';
    g.font = `700 ${h * 0.15}px ${MONO}`; g.fillText(vid, w * rear, h * 0.60);
    g.fillStyle = accent; g.fillRect(w * rear - w * 0.14, h * 0.69, w * 0.28, h * 0.012);
    if (weathered) {
      const rr = (() => { let a = 12345; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
      const g2 = g.createLinearGradient(0, h * 0.5, 0, h); g2.addColorStop(0, 'rgba(70,58,44,0)'); g2.addColorStop(1, 'rgba(70,58,44,.42)');
      g.fillStyle = g2; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 320; i++) { const x = rr() * w, y = rr() * h * 0.75, l = rr() * h * 0.35; g.strokeStyle = `rgba(95,85,72,${0.025 + rr() * 0.05})`; g.lineWidth = 1 + rr() * 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rr() - 0.5) * 5, y + l); g.stroke(); }
      for (let i = 0; i < 14000; i++) { g.fillStyle = `rgba(20,16,10,${rr() * 0.07})`; g.fillRect(rr() * w, rr() * h, 1 + rr() * 2, 1 + rr() * 2); }
    }
  });
}

// Indian-style commercial number plate (black on yellow).
export function plateTexture(vid) {
  return make(512, 256, (g, w, h) => {
    g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#111'; g.lineWidth = 10; g.strokeRect(8, 8, w - 16, h - 16);
    const parts = vid.split('-');
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${h * 0.36}px ${MONO}`;
    g.fillText(parts.slice(0, 2).join(' '), w / 2, h * 0.34);
    g.fillText(parts.slice(2).join(' '), w / 2, h * 0.70);
  });
}

// Red/white conspicuity tape across the bottom of the rear doors.
export function chevronTexture() {
  return make(512, 64, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8202f';
    for (let x = -h; x < w + h; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 32 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill(); }
  }, { repeat: true });
}

// Interior wall / ceiling: white FRP sheets with seams every 1.2 m.
export function panelTexture(lengthM, heightM) {
  const W = 1024, H = Math.max(64, Math.round((1024 * heightM) / lengthM));
  return make(W, H, (g, w, h) => {
    g.fillStyle = '#f1f5f8'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(110,130,145,.35)'; g.lineWidth = 2;
    const step = (w / lengthM) * 1.2;
    for (let x = step; x < w; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, 'rgba(0,0,0,.0)'); grd.addColorStop(1, 'rgba(0,0,0,.06)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  });
}

// Aluminium T-section floor: ribs running along the length of the truck.
export function floorTextures() {
  const bump = make(256, 256, (g, w, h) => {
    g.fillStyle = '#777'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { g.fillStyle = '#fff'; g.fillRect(0, y + 2, w, 8); g.fillStyle = '#222'; g.fillRect(0, y + 12, w, 3); }
  }, { srgb: false, repeat: true });
  const color = make(256, 256, (g, w, h) => {
    g.fillStyle = '#c4ccd2'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { g.fillStyle = '#d9e0e5'; g.fillRect(0, y + 2, w, 8); g.fillStyle = '#8f9aa3'; g.fillRect(0, y + 12, w, 3); }
  }, { repeat: true });
  return { bump, color };
}

// Cartons stacked on pallets: kraft or white with tape and a label.
export function cartonTexture(kind, accent) {
  const base = ['#c9a77a', '#f3f5f7', '#dfe9f2'][kind % 3];
  return make(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(60,40,20,.35)'; g.lineWidth = 3;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, (h / 4) * i); g.lineTo(w, (h / 4) * i); g.stroke(); }
    for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo((w / 3) * i, 0); g.lineTo((w / 3) * i, h); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(0, h * 0.47, w, h * 0.06);       // tape
    g.fillStyle = accent; g.fillRect(w * 0.08, h * 0.08, w * 0.22, h * 0.12);          // label block
    g.fillStyle = '#0B1A2E'; g.font = `700 ${h * 0.07}px ${FONT}`; g.textAlign = 'left';
    g.fillText('KEEP FROZEN', w * 0.34, h * 0.17);
    snowflake(g, w * 0.82, h * 0.78, h * 0.09, '#2a5d86', 5);
  }, { repeat: true });
}

// Perforated air chute under the ceiling.
export function perforatedTexture() {
  return make(256, 64, (g, w, h) => {
    g.fillStyle = '#e3eaef'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#566a7a';
    for (let y = 8; y < h; y += 14) for (let x = 6; x < w; x += 14) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  }, { repeat: true });
}

// Asphalt road: aggregate speckle, worn tyre tracks, white edge lines and a dashed centre line.
export function roadTexture() {
  return make(1024, 1024, (g, w, h) => {
    g.fillStyle = '#3b3d40'; g.fillRect(0, 0, w, h);
    let a = 99; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    const row = (z) => ((z + 3.6) / 12) * h;
    g.fillStyle = 'rgba(20,20,22,.35)'; for (const z of [-0.8, 0.8]) g.fillRect(0, row(z) - 55, w, 110);
    for (let i = 0; i < 160000; i++) { const v = 40 + r() * 70; g.fillStyle = `rgba(${v},${v},${v + 3},${0.25 + r() * 0.4})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(15,15,15,${0.2 + r() * 0.3})`; g.lineWidth = 1 + r() * 2; g.beginPath(); const x = r() * w, y = r() * h; g.moveTo(x, y); g.bezierCurveTo(x + 60, y + 30 * (r() - 0.5), x + 120, y + 60 * (r() - 0.5), x + 200 * r(), y + 80 * (r() - 0.5)); g.stroke(); }
    g.fillStyle = 'rgba(235,235,230,.9)'; g.fillRect(0, row(-3.0) - 7, w, 14); g.fillRect(0, row(8.0) - 7, w, 14);
    for (let x = 0; x < w; x += 512) g.fillRect(x, row(3.4) - 6, 330, 12);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(60,60,60,${r() * 0.5})`; g.fillRect(r() * w, row(-3.0) - 8 + r() * 16, 2, 2); }
  }, { repeat: true });
}
