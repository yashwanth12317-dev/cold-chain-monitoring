import { useMemo } from 'react';

// Stylised map of the Kongu region (drawn in code, no tiles needed).
const CITIES = [
  ['Salem', 1090, 230], ['Namakkal', 1010, 370], ['Karur', 1200, 560], ['Erode', 820, 480],
  ['Tiruppur', 590, 630], ['Coimbatore', 350, 730], ['Pollachi', 470, 880], ['Dharapuram', 800, 740],
];
const ROUTES = [
  'M820 480 Q900 400 1010 370', 'M1010 370 Q1040 300 1090 230', 'M820 480 Q700 560 590 630',
  'M590 630 Q460 690 350 730', 'M820 480 Q1050 470 1200 560', 'M590 630 Q700 700 800 740', 'M350 730 Q400 820 470 880',
];
export const FOCUS = { x: 915, y: 425 };

function rnd(seed) { let a = seed; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

export default function MapArt({ detail = true }) {
  const roads = useMemo(() => {
    const r = rnd(7), out = [];
    for (let i = 0; i < 46; i++) {
      const x = r() * 1600, y = r() * 1000, a = r() * Math.PI, l = 140 + r() * 320;
      out.push(`M${x.toFixed(0)} ${y.toFixed(0)} q${(Math.cos(a) * l * 0.5 + (r() - .5) * 80).toFixed(0)} ${(Math.sin(a) * l * 0.5 + (r() - .5) * 80).toFixed(0)} ${(Math.cos(a) * l).toFixed(0)} ${(Math.sin(a) * l).toFixed(0)}`);
    }
    return out;
  }, []);
  return (
    <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true">
      <defs>
        <linearGradient id="land" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#eef4f8" /><stop offset="1" stopColor="#dfe9f0" /></linearGradient>
        <pattern id="grid" width="80" height="80" patternUnits="userSpaceOnUse"><path d="M80 0H0V80" fill="none" stroke="#c8d6e1" strokeWidth="1" /></pattern>
      </defs>
      <rect width="1600" height="1000" fill="url(#land)" />
      <rect width="1600" height="1000" fill="url(#grid)" opacity=".55" />
      <path d="M-20 120 Q300 200 520 90 T1000 40 T1650 140 V-20 H-20Z" fill="#cfe6f3" opacity=".7" />
      <path d="M200 1020 Q420 820 700 900 T1200 840 T1650 920 V1020Z" fill="#d5ead9" opacity=".7" />
      <path d="M-20 520 Q260 470 420 560 T760 600 T1100 700 T1650 640" fill="none" stroke="#bcdcee" strokeWidth="26" strokeLinecap="round" opacity=".85" />
      {detail && roads.map((d, i) => <path key={i} d={d} fill="none" stroke="#fff" strokeWidth={i % 5 === 0 ? 7 : 3.5} strokeLinecap="round" opacity=".95" />)}
      {ROUTES.map((d, i) => (
        <g key={i}>
          <path d={d} fill="none" stroke="#f2b84b" strokeWidth="11" strokeLinecap="round" opacity=".9" />
          <path d={d} fill="none" stroke="#0A8FB8" strokeWidth="5" strokeLinecap="round" strokeDasharray="14 14"><animate attributeName="stroke-dashoffset" from="0" to="-56" dur="2.2s" repeatCount="indefinite" /></path>
        </g>
      ))}
      {CITIES.map(([n, x, y]) => (
        <g key={n}><circle cx={x} cy={y} r="13" fill="#fff" stroke="#0B1A2E" strokeWidth="4" /><text x={x + 22} y={y + 8} fontSize="26" fontWeight="700" fill="#0B1A2E" stroke="#fff" strokeWidth="6" paintOrder="stroke" fontFamily="Inter,Arial,sans-serif">{n}</text></g>
      ))}
      {ROUTES.slice(0, 6).map((d, i) => (
        <g key={'t' + i}><circle r="15" fill="#12A36A" stroke="#fff" strokeWidth="5"><animateMotion dur={`${14 + i * 3}s`} repeatCount="indefinite" path={d} keyPoints={i % 2 ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" /></circle></g>
      ))}
      <g transform={`translate(${FOCUS.x} ${FOCUS.y})`}>
        <circle r="46" fill="#0A8FB8" opacity=".18"><animate attributeName="r" values="30;70;30" dur="2s" repeatCount="indefinite" /></circle>
        <circle r="20" fill="#0A8FB8" stroke="#fff" strokeWidth="6" />
        <rect x="30" y="-62" width="250" height="46" rx="14" fill="#0B1A2E" /><text x="46" y="-31" fontSize="24" fontWeight="700" fill="#fff" fontFamily="JetBrains Mono,monospace">TN-38-CB-4721 · −19.6°</text>
      </g>
    </svg>
  );
}
