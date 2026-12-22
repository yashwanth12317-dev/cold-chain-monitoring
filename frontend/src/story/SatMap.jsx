import { useLayoutEffect, useMemo, useRef } from 'react';

// Real satellite imagery (Esri World Imagery) with FrostGuard routes drawn on top.
const TILE = 256;
const px = (lat, lng, z) => {
  const n = 2 ** z * TILE, s = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};
const CITY = {
  Salem: [11.664, 78.146], Namakkal: [11.219, 78.168], Karur: [10.96, 78.077], Erode: [11.341, 77.717],
  Tiruppur: [11.108, 77.341], Coimbatore: [11.017, 76.956], Pollachi: [10.658, 77.008], Dharapuram: [10.738, 77.52],
};
const LINKS = [['Erode', 'Namakkal'], ['Namakkal', 'Salem'], ['Erode', 'Tiruppur'], ['Tiruppur', 'Coimbatore'], ['Erode', 'Karur'], ['Tiruppur', 'Dharapuram'], ['Coimbatore', 'Pollachi']];
const FOCUS_LL = [11.285, 77.94];
const Z = 11, NX = 15, NY = 9;
const [fx, fy] = px(FOCUS_LL[0], FOCUS_LL[1], Z);
const ox = (Math.floor(fx / TILE) - 7) * TILE, oy = (Math.floor(fy / TILE) - 4) * TILE;
const loc = (ll, z = Z) => { const [x, y] = px(ll[0], ll[1], z); return [x - ox, y - oy]; };
export const W = NX * TILE, H = NY * TILE;
export const FOCUS = loc(FOCUS_LL);
const url = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

function Tiles({ z, cx, cy, nx, ny, style }) {
  const tiles = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) tiles.push(<img key={`${i}-${j}`} src={url(z, cx + i, cy + j)} alt="" width={TILE} height={TILE} draggable={false} decoding="async" />);
  return <div className="sat-tiles" style={{ width: nx * TILE, gridTemplateColumns: `repeat(${nx}, ${TILE}px)`, ...style }}>{tiles}</div>;
}

export default function SatMap({ compact = false }) {
  const root = useRef(null), inner = useRef(null);
  useLayoutEffect(() => {
    const el = root.current; if (!el) return undefined;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const s = compact ? 0.3 : Math.max(r.width / W, r.height / H) * 1.02;
      inner.current.style.transform = `scale(${s}) translate(${-FOCUS[0]}px, ${-FOCUS[1]}px)`;
    };
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, [compact]);

  const [f13x, f13y] = px(FOCUS_LL[0], FOCUS_LL[1], 13);
  const c13x = Math.floor(f13x / TILE) - 5, c13y = Math.floor(f13y / TILE) - 3;
  const left13 = (c13x * TILE) / 4 - ox, top13 = (c13y * TILE) / 4 - oy;
  const routes = useMemo(() => LINKS.map(([a, b]) => {
    const A = loc(CITY[a]), B = loc(CITY[b]);
    const mx = (A[0] + B[0]) / 2 + (B[1] - A[1]) * 0.12, my = (A[1] + B[1]) / 2 - (B[0] - A[0]) * 0.12;
    return `M${A[0].toFixed(0)} ${A[1].toFixed(0)} Q${mx.toFixed(0)} ${my.toFixed(0)} ${B[0].toFixed(0)} ${B[1].toFixed(0)}`;
  }), []);

  return (
    <div className="sat" ref={root}>
      <div className="sat-inner" ref={inner} style={{ width: W, height: H }}>
        <Tiles z={Z} cx={Math.floor(fx / TILE) - 7} cy={Math.floor(fy / TILE) - 4} nx={NX} ny={NY} />
        {!compact && (
          <div className="sat-hi" style={{ left: left13, top: top13, width: 10 * TILE, height: 7 * TILE, transform: 'scale(.25)', transformOrigin: '0 0' }}>
            <Tiles z={13} cx={c13x} cy={c13y} nx={10} ny={7} />
          </div>
        )}
        <svg className="sat-svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <defs><filter id="glow"><feGaussianBlur stdDeviation="5" /></filter></defs>
          {routes.map((d, i) => (
            <g key={i}>
              <path d={d} fill="none" stroke="#FFD21F" strokeWidth="12" opacity=".45" filter="url(#glow)" />
              <path d={d} fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeDasharray="10 12"><animate attributeName="stroke-dashoffset" from="0" to="-44" dur="1.8s" repeatCount="indefinite" /></path>
            </g>
          ))}
          {Object.entries(CITY).map(([n, ll]) => { const [x, y] = loc(ll); return (
            <g key={n}><circle cx={x} cy={y} r="6" fill="#fff" stroke="#0B1A2E" strokeWidth="2.5" />
              <text x={x + 12} y={y + 7} fontSize="22" fontWeight="700" fill="#fff" stroke="#0b1620" strokeWidth="5" paintOrder="stroke" fontFamily="IBM Plex Sans,Arial,sans-serif">{n}</text></g>
          ); })}
          {routes.slice(0, 6).map((d, i) => (
            <g key={'t' + i}><circle r="9" fill="#18e08f" stroke="#fff" strokeWidth="3"><animateMotion dur={`${16 + i * 4}s`} repeatCount="indefinite" path={d} keyPoints={i % 2 ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" /></circle></g>
          ))}
          <g transform={`translate(${FOCUS[0]} ${FOCUS[1]})`}>
            <circle r="26" fill="#FFD21F" opacity=".3"><animate attributeName="r" values="14;40;14" dur="2s" repeatCount="indefinite" /></circle>
            <circle r="9" fill="#FFD21F" stroke="#111" strokeWidth="3.5" />
            <rect x="16" y="-40" width="176" height="28" rx="9" fill="#111" opacity=".94" /><text x="26" y="-21" fontSize="15" fontWeight="700" fill="#FFD21F" fontFamily="IBM Plex Sans,Arial,sans-serif">TN-38-CB-4721 · −19.6°C</text>
          </g>
        </svg>
      </div>
    </div>
  );
}
