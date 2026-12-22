import { useEffect, useMemo, useRef, useState } from 'react';
import { clock, deg, whole } from './facts.js';

const H = 220, L = 44, R = 12, TOP = 12, BOT = 26;

// Plain line chart. points: [{ t: seconds, <key>: temperature }], lines: [[key, name]],
// limit: highest safe temperature, floor: lowest safe temperature (optional).
export default function Chart({ points, lines, limit, floor }) {
  const box = useRef(null);
  const [W, setW] = useState(480);
  const [at, setAt] = useState(null);
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width))); o.observe(box.current); return () => o.disconnect(); }, []);
  const g = useMemo(() => {
    const temps = points.flatMap((p) => lines.map(([k]) => p[k])).filter(Number.isFinite);
    let lo = Math.min(...temps, floor ?? limit) - 1, hi = Math.max(...temps, limit) + 1;
    const step = hi - lo > 24 ? 10 : hi - lo > 10 ? 5 : 2;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    const x = (t) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R), y = (v) => TOP + ((hi - v) / (hi - lo)) * (H - TOP - BOT);
    const ticks = []; for (let v = lo; v <= hi; v += step) ticks.push(v);
    const n = W < 420 ? 3 : 5;
    return { x, y, ticks, times: Array.from({ length: n }, (_, i) => t0 + ((t1 - t0) * i) / (n - 1)),
      paths: lines.map(([k]) => points.filter((p) => Number.isFinite(p[k])).map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('')) };
  }, [points, lines, limit, floor, W]);

  const short = points[points.length - 1].t - points[0].t < 300; // under 5 minutes the seconds matter
  const last = points.length - 1, i = at == null ? last : Math.min(at, last), p = points[i];
  const point = (e) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const t = points[0].t + ((px - L) / (W - L - R)) * (points[last].t - points[0].t);
    setAt(points.reduce((best, q, n) => (Math.abs(q.t - t) < Math.abs(points[best].t - t) ? n : best), 0));
  };
  const key = (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { e.preventDefault(); setAt(Math.max(0, Math.min(last, i + move))); }
  };
  const words = lines.map(([k, name]) => `${name} ${deg(p[k])}`).join(', ');
  return (
    <div className="chart">
      <div className="legend">
        <b>{at == null ? 'Latest' : clock(p.t)}</b>
        {lines.map(([k, name], n) => <span key={k}><svg width="22" height="6" aria-hidden="true"><line x1="1" x2="21" y1="3" y2="3" className={`l${n}`} /></svg>{name} {deg(p[k])}</span>)}
      </div>
      <div ref={box} className="plot" tabIndex={0} role="img" aria-label={`At ${clock(p.t)}: ${words}. Use the arrow keys to read other times.`} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        <svg width={W} height={H} aria-hidden="true">
          {g.ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={g.y(v)} y2={g.y(v)} className="grid" /><text x={L - 8} y={g.y(v) + 4} textAnchor="end">{whole(v)}°</text></g>)}
          {g.times.map((t, n) => <text key={n} x={g.x(t)} y={H - 6} textAnchor={n === 0 ? 'start' : n === g.times.length - 1 ? 'end' : 'middle'}>{clock(t, short)}</text>)}
          {[limit, floor].filter((v) => v != null).map((v) => <g key={v}><line x1={L} x2={W - R} y1={g.y(v)} y2={g.y(v)} className="limit" /><text x={L + 4} y={g.y(v) + 14} className="limit-t">Limit {whole(v)}°</text></g>)}
          {g.paths.map((d, n) => <path key={n} d={d} className={`l${n}`} />)}
          {at != null && <line x1={g.x(p.t)} x2={g.x(p.t)} y1={TOP} y2={H - BOT} className="cross" />}
          {lines.map(([k], n) => Number.isFinite(p[k]) && <circle key={k} cx={g.x(p.t)} cy={g.y(p[k])} r="3.5" className={`d${n}`} />)}
        </svg>
      </div>
    </div>
  );
}
