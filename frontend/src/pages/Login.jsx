import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Phone from '../story/Phone.jsx';
import SatMap from '../story/SatMap.jsx';
import '../story/story.css';

const TruckScene = lazy(() => import('../three/Scene.jsx'));
const NO_TAGS = { current: 0 };
const SHOWCASE = { vid: 'TN-38-CB-4721', entry: { temp_rear: -18.9, temp_mid: -19.6, temp_front: -20.4, route_color: '#0A8FB8' } };

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (p, a, b) => clamp((p - a) / (b - a));
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
// Scroll holds: the story pauses at each caption so it can be read.
const HOLDS = [[0.05, 0.055], [0.27, 0.05], [0.45, 0.05], [0.6, 0.05], [0.76, 0.055], [0.885, 0.03]];
const HOLD_SUM = HOLDS.reduce((a, h) => a + h[1], 0);
const WARP = (() => {
  const pts = [[0, 0]]; let r = 0, sp = 0;
  for (const [sh, w] of HOLDS) { r += (sh - sp) * (1 - HOLD_SUM); pts.push([r, sh]); r += w; pts.push([r, sh]); sp = sh; }
  pts.push([1, 1]); return pts;
})();
const warp = (x) => { for (let i = 1; i < WARP.length; i++) { const [r1, s1] = WARP[i]; if (x <= r1) { const [r0, s0] = WARP[i - 1]; return r1 === r0 ? s1 : s0 + ((x - r0) / (r1 - r0)) * (s1 - s0); } } return 1; };
const CAPTIONS = [
  [0.0, 0.17, 'Your cold chain, in your pocket.', 'Scroll to begin'],
  [0.2, 0.35, 'Every truck. One live map.', 'Eight trucks, tracked in real time'],
  [0.37, 0.5, 'Pick a truck. Go closer.', ''],
  [0.52, 0.67, 'Meet the cold chain.', 'Refrigerated, monitored, accountable'],
  [0.68, 0.83, 'Step inside. Feel every degree.', 'Front, middle and rear sensors'],
  [0.85, 0.93, 'Back to the big picture.', ''],
];

export default function Login() {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [phase, setPhase] = useState({ intro: !reduced, final: reduced, live: reduced });
  const R = useRef({});
  const introRef = useRef(0);
  const tagVis = useRef(0);

  useEffect(() => {
    if (reduced) return undefined;
    let raf, cur = 0, last = '';
    const set = (k, st) => { const el = R.current[k]; if (el) Object.assign(el.style, st); };
    const apply = (p) => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const fit = Math.max(vw / 276, vh / 586) * 1.02;
      // phone
      const pz = ease(seg(p, 0.03, 0.22)), t = performance.now() / 1000;
      set('phone', {
        transform: `translate(-50%,-50%) perspective(1500px) rotateY(${lerp(-24, 0, ease(seg(p, 0, 0.18))) + Math.sin(t * 0.7) * 2.5 * (1 - pz)}deg) rotateX(${lerp(9, 0, ease(seg(p, 0, 0.18)))}deg) rotateZ(${lerp(-5, 0, pz)}deg) scale(${lerp(Math.min(1, vh / 760), fit, pz)})`,
        opacity: 1 - ease(seg(p, 0.19, 0.25)),
      });
      set('phoneMap', { opacity: ease(seg(p, 0.08, 0.13)) });
      set('bg', { opacity: 1 - ease(seg(p, 0.13, 0.24)), transform: `scale(${lerp(1.05, 1.25, p * 3)})` });
      set('glare', { transform: `translateX(${lerp(-40, 60, seg(p, 0, 0.2))}%)` });
      set('phoneApp', { opacity: 1 - ease(seg(p, 0.08, 0.13)) });
      ['c1', 'c2', 'c3'].forEach((k, i) => set(k, { transform: `translateZ(0) translate(${(i % 2 ? 1 : -1) * lerp(0, 120, pz)}px, ${lerp(0, -80 * (i + 1), pz)}px)`, opacity: (1 - ease(seg(p, 0.1, 0.17))) * ease(seg(p, 0.0, 0.05)) }));
      // map
      const a = ease(seg(p, 0.18, 0.25)), out = 1 - ease(seg(p, 0.5, 0.57)), back = ease(seg(p, 0.85, 0.9));
      let op, tilt, zoom, origin = '50% 50%', blur = 0;
      if (p < 0.7) {
        op = a * out;
        tilt = lerp(0, 58, ease(seg(p, 0.25, 0.42)));
        zoom = lerp(1, 2.0, ease(seg(p, 0.25, 0.42))) * lerp(1, 3.2, ease(seg(p, 0.42, 0.56)));
      } else {
        op = back; origin = '50% 50%';
        const q = ease(seg(p, 0.85, 1));
        tilt = lerp(42, 14, q); zoom = lerp(2.2, 1.12, q); blur = lerp(0, 6, seg(p, 0.92, 1));
      }
      set('map', { opacity: op, transform: `perspective(1300px) rotateX(${tilt}deg) scale(${zoom})`, transformOrigin: origin, filter: blur ? `blur(${blur}px)` : 'none' });
      // truck
      introRef.current = seg(p, 0.5, 0.86);
      set('truck', { opacity: ease(seg(p, 0.46, 0.54)) * (1 - ease(seg(p, 0.84, 0.88))) });
      set('flare', { opacity: ease(seg(p, 0.79, 0.86)) * (1 - ease(seg(p, 0.86, 0.93))) });
      // captions
      CAPTIONS.forEach(([s, e], i) => {
        const o = (s === 0 ? 1 : ease(seg(p, s, s + 0.03))) * (1 - ease(seg(p, e - 0.03, e)));
        set('cap' + i, { opacity: o, transform: `translateY(${(s === 0 ? 0 : lerp(18, 0, ease(seg(p, s, s + 0.04)))) - lerp(0, 14, seg(p, e - 0.03, e))}px)` });
      });
      set('hint', { opacity: 1 - seg(p, 0.01, 0.05) });
      set('bar', { transform: `scaleX(${p})` });
      // login
      const li = ease(seg(p, 0.9, 0.97));
      set('login', { opacity: li, transform: `translateY(${lerp(36, 0, li)}px)`, pointerEvents: p > 0.93 ? 'auto' : 'none', visibility: li > 0.001 ? 'visible' : 'hidden' });
      const ph = { intro: p < 0.9 && p > 0.3, final: p > 0.8, live: p > 0.93 };
      set('top', { color: p > 0.9 ? '#0B1A2E' : '#fff' });
      const key = `${+ph.intro}${+ph.final}${+ph.live}`;
      if (key !== last) { last = key; setPhase(ph); }
    };
    const loop = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const target = max > 0 ? warp(window.scrollY / max) : 0;
      cur += (target - cur) * 0.07;
      if (Math.abs(target - cur) < 0.0005) cur = target;
      apply(cur);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [reduced]);

  const ref = (k) => (el) => { R.current[k] = el; };
  const skip = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  return (
    <div className={`story ${reduced ? 'story-flat' : ''}`}>
      <div className="story-stage">
        {!reduced && (
          <>
            <div className="layer story-bg" ref={ref('bg')} />
            <div className="layer map-layer" ref={ref('map')}><SatMap /></div>
            <div className="layer phone-layer"><div className="phone-wrap" ref={ref('phone')}>
              <Phone mapRef={ref('phoneMap')} appRef={ref('phoneApp')} glareRef={ref('glare')} />
              <div className="float-chip fc1" ref={ref('c1')}><b>−19.6 °C</b><span>TN-38-CB-4721 · Safe</span></div>
              <div className="float-chip fc2" ref={ref('c2')}><b>Door closed</b><span>Erode Cold Carrier 2</span></div>
              <div className="float-chip fc3 warn" ref={ref('c3')}><b>⚠ −14.9 °C</b><span>TN-39-CC-735 · Alert</span></div>
            </div></div>
            <div className="layer truck-layer" ref={ref('truck')}>
              {phase.intro && <Suspense fallback={null}><TruckScene vid={SHOWCASE.vid} entry={SHOWCASE.entry} interactive={false} intro={introRef} tagVis={tagVis} cinematic fov={30} camera={[5, 1.5, 12.5]} /></Suspense>}
            </div>
            <div className="layer flare" ref={ref('flare')} />
            {CAPTIONS.map(([, , h, s], i) => <div key={i} className="caption" ref={ref('cap' + i)}><span className="cap-k">{String(i + 1).padStart(2, '0')} / {String(CAPTIONS.length).padStart(2, '0')}</span><h2>{h}</h2>{s && <p>{s}</p>}</div>)}
            <div className="scroll-hint" ref={ref('hint')}><span>Scroll</span><i /></div>
            <div className="grain" /><div className="cine-vignette" />
            <div className="attribution">Imagery © Esri, Maxar, Earthstar Geographics</div>
            <div className="story-bar"><i ref={ref('bar')} /></div>
          </>
        )}
        <header className="login-top story-top" ref={ref('top')}>
          <a href="/login" className="brand"><span aria-hidden="true">❄</span> FrostGuard</a>
          <div className="story-actions">{!reduced && <button type="button" className="skip" onClick={skip}>Skip intro</button>}</div>
        </header>
        <div className="layer login-layer" ref={ref('login')} style={reduced ? { opacity: 1 } : { opacity: 0, visibility: 'hidden' }}>
          <LoginBody final={phase.final} />
        </div>
      </div>
    </div>
  );
}

function LoginBody({ final }) {
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!id.trim() || !pw) { setError('Enter your login ID and password.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: id.trim(), password: pw }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) { window.location.assign(data.next || '/'); return; }
      setError(data.message || 'Sign-in failed. Try again.');
    } catch (err) {
      setError('Cannot reach FrostGuard. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page login-inner">
      <main className="login-grid">
        <section className="login-visual" aria-label="Truck preview">
          {final && <Suspense fallback={<div className="truck-canvas skeleton" aria-hidden="true">Building truck…</div>}>
            <TruckScene vid={SHOWCASE.vid} entry={SHOWCASE.entry} camera={[-9.5, 3.2, 9]} fov={34} doorsOpen={false} cinematic tagVis={NO_TAGS} />
          </Suspense>}
        </section>
        <section className="login-card-wrap">
          <form className="card login-card" onSubmit={submit} noValidate>
            <h1>Sign in</h1>
            <p className="muted">Open your fleet command centre.</p>
            {error && <div role="alert" className="login-error">{error}</div>}
            <label htmlFor="login-id">Login ID</label>
            <input id="login-id" name="username" autoComplete="username" value={id}
              onChange={(e) => setId(e.target.value)} className="field" autoFocus />
            <label htmlFor="login-pw">Password</label>
            <div className="pw-wrap">
              <input id="login-pw" name="password" type={show ? 'text' : 'password'} autoComplete="current-password"
                value={pw} onChange={(e) => setPw(e.target.value)} className="field" />
              <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)}
                aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                {show ? 'Hide' : 'Show'}
              </button>
            </div>
            <button className="btn btn-primary wide" type="submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <div className="login-links">
              <a href="mailto:support@example.com?subject=Password%20reset">Forgot password?</a>
              <a href="mailto:support@example.com?subject=Login%20help">Need help?</a>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
