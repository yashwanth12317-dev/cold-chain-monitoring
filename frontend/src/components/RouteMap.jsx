import { useEffect, useRef } from 'react';

// Animated contour map with hub pins and trucks moving along routes (Kongu region).
const HUBS = [
  { name: 'Coimbatore', lat: 11.0168, lng: 76.9558 },
  { name: 'Tirupur', lat: 11.1085, lng: 77.3411 },
  { name: 'Erode', lat: 11.341, lng: 77.7172 },
  { name: 'Perundurai', lat: 11.275, lng: 77.585 },
  { name: 'Salem', lat: 11.6643, lng: 78.146 },
  { name: 'Namakkal', lat: 11.2189, lng: 78.1674 },
  { name: 'Karur', lat: 10.9601, lng: 78.0766 },
  { name: 'Nilgiris', lat: 11.4102, lng: 76.695 },
];
const ROUTES = [
  ['Coimbatore', 'Tirupur', 'Erode'],
  ['Erode', 'Perundurai', 'Salem'],
  ['Namakkal', 'Karur'],
  ['Nilgiris', 'Coimbatore'],
];

export default function RouteMap() {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf, t0 = performance.now(), w = 0, h = 0;
    const proj = (lat, lng) => ({
      x: ((lng - 76.4) / (78.4 - 76.4)) * (w * 0.84) + w * 0.08,
      y: ((11.9 - lat) / (11.9 - 10.8)) * (h * 0.84) + h * 0.08,
    });
    const pt = (name) => HUBS.find((x) => x.name === name);
    const path = (names) => names.map((n) => proj(pt(n).lat, pt(n).lng));
    const routes = ROUTES.map(path);
    const resize = () => {
      const r = cv.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2);
      w = r.width; h = r.height; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const draw = (now) => {
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, w, h);
      // contour lines
      ctx.lineWidth = 1;
      for (let k = 0; k < 16; k++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 6) {
          const y = h * (0.1 + k * 0.05) + Math.sin(x * 0.012 + k * 0.5 + (reduced ? 0 : t * 0.3)) * 18 + Math.cos(x * 0.006 - k) * 12;
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(159,179,200,${0.08 + (k % 4) * 0.03})`;
        ctx.stroke();
      }
      // routes
      routes.forEach((pts, ri) => {
        ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.strokeStyle = 'rgba(79,195,247,0.55)'; ctx.setLineDash([4, 6]); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
        // moving truck along route
        if (!reduced) {
          const segs = pts.length - 1; const u = ((t * 0.08 + ri * 0.23) % 1) * segs;
          const s = Math.floor(u), f = u - s;
          const a = pts[s], b = pts[Math.min(s + 1, segs)];
          const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
          ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = '#26C6DA'; ctx.fill();
          ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(38,198,218,0.35)'; ctx.stroke();
        }
      });
      // pins
      HUBS.forEach((hb) => {
        const p = proj(hb.lat, hb.lng);
        ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#4FC3F7'; ctx.fill();
        ctx.font = '600 12px Inter, sans-serif'; ctx.fillStyle = 'rgba(244,248,251,0.9)';
        ctx.fillText(hb.name, p.x + 8, p.y - 8);
      });
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    resize(); draw(performance.now());
    window.addEventListener('resize', () => { resize(); draw(performance.now()); });
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="route-map" role="img" aria-label="Map of Kongu region hubs and truck routes" />;
}
