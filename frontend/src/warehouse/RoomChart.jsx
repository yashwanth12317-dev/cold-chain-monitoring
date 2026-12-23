import { useEffect, useMemo, useRef, useState } from 'react';
import { GlideTabs, Skel } from '../console/motion.jsx';
import { IST } from '../lib/fleet.js';
import { deg, rangeText, usePolled } from './data.js';

const HOURS = [[1, '1H'], [6, '6H'], [24, '24H']];
const H = 230, L = 46, R = 14, TOP = 14, BOT = 28;
const clock = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit' });

// One room's temperature over time, with its allowed range shaded.
export default function RoomChart({ wid, room }) {
  const [hours, setHours] = useState(6);
  const { data } = usePolled(`/api/warehouse/history?warehouse=${wid}&room=${room.id}&hours=${hours}`, 30000);
  const box = useRef(null);
  const [W, setW] = useState(600);
  const [at, setAt] = useState(null);
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width))); o.observe(box.current); return () => o.disconnect(); }, []);
  useEffect(() => setAt(null), [wid, room.id, hours]);

  const g = useMemo(() => {
    const pts = data?.points;
    if (!pts?.length) return null;
    const temps = pts.map((p) => p.temp);
    const cold = room.kind === 'frozen' || room.kind === 'blast';
    let lo = Math.min(...temps, cold ? room.max - 2 : room.min) - 1, hi = Math.max(...temps, room.max) + 1;
    const step = hi - lo > 14 ? 5 : 2;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
    const y = (v) => TOP + ((hi - v) / (hi - lo)) * (H - TOP - BOT);
    const ticks = []; for (let v = lo; v <= hi; v += step) ticks.push(v);
    const n = W < 420 ? 3 : 5;
    return { pts, x, y, ticks, times: Array.from({ length: n }, (_, i) => t0 + ((t1 - t0) * i) / (n - 1)),
      d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.temp).toFixed(1)}`).join(' '),
      band: [y(Math.min(hi, room.max)), y(Math.max(lo, room.min))] };
  }, [data, W, room.kind, room.min, room.max]);

  const last = g && g.pts.length - 1;
  const pick = (e) => {
    if (!g) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setAt(Math.max(0, Math.min(last, Math.round(((px - L) / (W - L - R)) * last))));
  };
  const key = (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move || !g) return;
    e.preventDefault(); setAt((i) => Math.max(0, Math.min(last, (i ?? last) + move)));
  };
  const p = g && g.pts[at == null ? last : Math.min(at, last)];
  return (
    <section className="wh-chart" aria-label={`${room.name} temperature history`}>
      <div className="wh-sec-head">
        <div><h3>{room.name} temperature</h3><p>{rangeText(room)}. The green band is the safe range.</p></div>
        <GlideTabs id="wh-hours" className="sm" label="Time range" items={HOURS} value={hours} onChange={setHours} />
      </div>
      <div ref={box} className="wh-plot" tabIndex={0} role="img" aria-label={p ? `${deg(p.temp)} at ${clock(p.t)}. Use the arrow keys to read other times.` : 'Loading'} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {!g ? <Skel style={{ width: '100%', height: H }} /> : (
          <>
            <svg width={W} height={H} aria-hidden="true">
              <rect x={L} width={W - L - R} y={g.band[0]} height={Math.max(0, g.band[1] - g.band[0])} className="band" />
              {g.ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={g.y(v)} y2={g.y(v)} className="gl" /><text x={L - 8} y={g.y(v) + 4} textAnchor="end">{String(v).replace('-', '−')}°</text></g>)}
              {g.times.map((t, i) => <text key={t} x={g.x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === g.times.length - 1 ? 'end' : 'middle'}>{clock(t)}</text>)}
              <line x1={L} x2={W - R} y1={g.band[0]} y2={g.band[0]} className="lim" />
              <path d={g.d} className="ln" />
              {at != null && <line x1={g.x(p.t)} x2={g.x(p.t)} y1={TOP} y2={H - BOT} className="cross" />}
              <circle cx={g.x(p.t)} cy={g.y(p.temp)} r="5" className="dot" />
            </svg>
            {at != null && <div className="wh-tip" style={{ left: Math.max(50, Math.min(W - 50, g.x(p.t))), top: Math.max(0, g.y(p.temp) - 62) }}><b>{deg(p.temp)}</b><span>{clock(p.t)}</span></div>}
          </>
        )}
      </div>
    </section>
  );
}
