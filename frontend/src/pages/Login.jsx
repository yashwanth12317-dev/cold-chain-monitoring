import { useEffect, useRef, useState } from 'react';
import SatMap from '../story/SatMap.jsx';
import Film from '../story/Film.jsx';
import '../story/story.css';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (p, a, b) => clamp((p - a) / (b - a));
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
// Timeline: night drive film (0–0.6) → camera rises into the map (0.5–0.64) → live map (0.64–0.84) → sign in.
const DRIVE_END = 0.6;
const TOTAL = 19; // seconds for the whole autoplay intro (the film video fills 0 to DRIVE_END of it)
const CAPTIONS = [
  [0.0, 0.15, 'Your cold chain, on the move.', 'FrostGuard cold chain monitoring'],
  [0.18, 0.32, 'Every degree. Every kilometre.', 'Front, middle and rear sensors, live'],
  [0.36, 0.5, 'Sealed. Cold. All night.', 'Holding −18 °C, with instant alerts'],
  [0.64, 0.82, 'Every truck. One live map.', 'Eight refrigerated trucks across Tamil Nadu'],
];

export default function Login() {
  // The create-account address opens straight on the form, without the film.
  const [reduced] = useState(() => location.pathname === '/signup' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [phase, setPhase] = useState({ intro: !reduced, final: reduced, live: reduced });
  const R = useRef({});
  const videoRef = useRef(null);
  const readyRef = useRef(false);
  const vidOk = useRef(false);
  const onReady = useRef(() => { readyRef.current = true; }).current;
  const onPlaying = useRef((ok) => { vidOk.current = ok; }).current;

  useEffect(() => {
    if (reduced) return undefined;
    let raf, cur = 0, last = '';
    const set = (k, st) => { const el = R.current[k]; if (el) Object.assign(el.style, st); };
    const apply = (p) => {
      // night drive: the film follows the scroll; as its camera reaches the sky it dissolves into the map
      const up = ease(seg(p, 0.52, 0.62));
      set('truck', { opacity: 1 - up, transform: `scale(${lerp(1, 1.18, up)})` });
      // map: starts zoomed in under the rising camera, settles flat, then tilts like a navigation view
      const m = ease(seg(p, 0.52, 0.64)), tilt = ease(seg(p, 0.64, 0.84)), dive = ease(seg(p, 0.84, 0.93));
      set('map', {
        opacity: m,
        transform: `perspective(1300px) rotateX(${lerp(0, 42, tilt) - lerp(0, 30, dive)}deg) scale(${lerp(3.4, 1.25, m) * lerp(1, 1.5, tilt) * lerp(1, 0.86, dive)})`,
        filter: dive > 0.01 ? `brightness(${lerp(1, 0.6, dive)})` : 'none',
      });
      // a yellow sweep marks the hand-over to sign-in
      const sw = seg(p, 0.84, 0.92);
      set('sweep', { transform: `translateX(${lerp(-110, 110, ease(sw))}%) skewX(-14deg)`, opacity: sw > 0 && sw < 1 ? 1 : 0 });
      CAPTIONS.forEach(([s, e], i) => {
        const o = (s === 0 ? 1 : ease(seg(p, s, s + 0.03))) * (1 - ease(seg(p, e - 0.03, e)));
        set('cap' + i, { opacity: o, transform: `translateY(${(s === 0 ? 0 : lerp(22, 0, ease(seg(p, s, s + 0.04)))) - lerp(0, 16, seg(p, e - 0.03, e))}px)` });
      });
      set('bar', { transform: `scaleX(${p})` });
      const li = ease(seg(p, 0.88, 0.96));
      set('login', { opacity: li, transform: `translateY(${lerp(40, 0, li)}px) scale(${lerp(0.98, 1, li)})`, pointerEvents: p > 0.92 ? 'auto' : 'none', visibility: li > 0.001 ? 'visible' : 'hidden' });
      const ph = { intro: p < 0.66, final: p > 0.82, live: p > 0.92 };
      const key = `${+ph.intro}${+ph.final}${+ph.live}`;
      if (key !== last) { last = key; setPhase(ph); }
    };
    // Autoplay: no page scrolling. A clock drives the same timeline the scroll used to drive.
    let elapsed = 0, prev = performance.now(), skipped = false;
    const failsafe = setTimeout(() => { readyRef.current = true; }, 7000); // never wait forever on a slow connection
    window.__fgSkip = () => { skipped = true; elapsed = TOTAL; videoRef.current?.pause(); };
    const loop = (now) => {
      const v = videoRef.current;
      if (readyRef.current && !skipped) {
        if (v && vidOk.current && !v.ended && v.duration) elapsed = Math.max(elapsed, (v.currentTime / v.duration) * TOTAL * DRIVE_END); // the video is the clock while it plays
        else elapsed = Math.min(TOTAL, elapsed + Math.min(0.05, (now - prev) / 1000));
      }
      prev = now;
      const target = elapsed / TOTAL;
      cur += (target - cur) * 0.12;
      if (Math.abs(target - cur) < 0.0004) cur = target;
      apply(cur);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); delete window.__fgSkip; clearTimeout(failsafe); };
  }, [reduced]);

  const ref = (k) => (el) => { R.current[k] = el; };
  const skip = () => { readyRef.current = true; window.__fgSkip?.(); }
  return (
    <div className={`story ${reduced ? 'story-flat' : ''}`}>
      <div className="story-stage">
        {!reduced && (
          <>
            <div className="layer map-layer" ref={ref('map')}><SatMap /></div>
            <div className="layer truck-layer film-layer" ref={ref('truck')}>
              {phase.intro && <Film videoRef={videoRef} onReady={onReady} onPlaying={onPlaying} />}
            </div>
            <div className="layer sweep" ref={ref('sweep')} />
            {CAPTIONS.map(([, , h, s], i) => <div key={i} className="caption" ref={ref('cap' + i)}><span className="cap-k">{String(i + 1).padStart(2, '0')} / {String(CAPTIONS.length).padStart(2, '0')}</span><h2>{h}</h2>{s && <p>{s}</p>}</div>)}
            <div className="grain" /><div className="cine-vignette" />
            <div className="attribution">Imagery © Esri, Maxar, Earthstar Geographics</div>
            <div className="story-bar"><i ref={ref('bar')} /></div>
          </>
        )}
        <header className="login-top story-top" ref={ref('top')}>
          <a href="/login" className="brand"><span className="brand-mark" aria-hidden="true">❄</span><span>Frost<b>Guard</b></span></a>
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
  const [leaving, setLeaving] = useState(false);
  const [mode, setMode] = useState(() => (location.pathname === '/signup' ? 'signup' : 'login')); // login | signup | asked
  const go = (m) => { setMode(m); setError(''); setPw(''); history.replaceState(null, '', m === 'signup' ? '/signup' : '/login'); };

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
      if (res.ok && data.ok) {
        const go = () => window.location.assign(data.next || '/');
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { go(); return; }
        try { sessionStorage.setItem('fg-arrive', '1'); } catch (err) { /* private mode */ }
        setLeaving(true); setTimeout(go, 700); return;
      }
      setError(data.message || 'Sign-in failed. Try again.');
    } catch (err) {
      setError('Cannot reach FrostGuard. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page login-inner">
      {leaving && <div className="warp-out" aria-hidden="true"><span>❄</span></div>}
      <main className="login-grid">
        <section className="login-visual" aria-label="Truck preview">
          <img className="login-hero" src="/static/app/intro/hero.webp" alt="FrostGuard refrigerated truck on a night highway" decoding="async" loading={final ? 'eager' : 'lazy'} />
        </section>
        <section className="login-card-wrap">
          {mode !== 'login' ? <SignUp asked={mode === 'asked'} onAsked={(username) => { go('asked'); setId(username); }} onLogin={() => go('login')} /> :
          <form className="card login-card" onSubmit={submit} noValidate>
            <h1>Sign in to FrostGuard</h1>
            <p className="muted">Live GPS and temperature monitoring for refrigerated trucks.</p>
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
            <div className="login-links"><span>New here? <button type="button" className="linkish" onClick={() => go('signup')}>Create an account</button></span></div>
          </form>}
        </section>
      </main>
    </div>
  );
}

// Asks for an account. The owner approves it before it can sign in.
function SignUp({ asked, onAsked, onLogin }) {
  const [v, setV] = useState({ name: '', username: '', password: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null); // { field, message }
  const set = (k) => (e) => { setV({ ...v, [k]: e.target.value }); setErr((x) => (x?.field === k ? null : x)); };
  async function submit(e) {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const r = await fetch('/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) onAsked(v.username.trim().toLowerCase());
      else setErr({ field: j.field, message: j.message || 'That did not work. Try again.' });
    } catch (x) { setErr({ message: 'Cannot reach FrostGuard. Check your connection and try again.' }); } finally { setBusy(false); }
  }
  if (asked) {
    return (
      <div className="card login-card" role="status">
        <h1>Almost there</h1>
        <p className="muted">Your account is saved. The owner of FrostGuard has to approve it, then you can sign in with your login ID and password.</p>
        <button type="button" className="btn btn-primary wide" onClick={onLogin}>Back to sign in</button>
      </div>
    );
  }
  const say = (k, hint) => (err?.field === k ? <p id={`su-${k}-h`} className="login-hint bad">{err.message}</p> : hint && <p id={`su-${k}-h`} className="login-hint">{hint}</p>);
  const bind = (k) => ({ id: `su-${k}`, name: k, value: v[k], onChange: set(k), className: 'field', 'aria-invalid': err?.field === k, 'aria-describedby': `su-${k}-h` });
  return (
    <form className="card login-card" onSubmit={submit} noValidate>
      <h1>Create an account</h1>
      <p className="muted">The owner approves new accounts before they can sign in.</p>
      {err && !err.field && <div role="alert" className="login-error">{err.message}</div>}
      <label htmlFor="su-name">Your name</label>
      <input {...bind('name')} autoComplete="name" autoFocus />{say('name')}
      <label htmlFor="su-username">Login ID</label>
      <input {...bind('username')} autoComplete="username" autoCapitalize="none" spellCheck="false" />{say('username', 'Letters and numbers, like asha or asha.k')}
      <label htmlFor="su-password">Password</label>
      <div className="pw-wrap">
        <input {...bind('password')} type={show ? 'text' : 'password'} autoComplete="new-password" />
        <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
      </div>{say('password', 'At least 8 characters')}
      <button className="btn btn-primary wide" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      <div className="login-links"><span>Already have an account? <button type="button" className="linkish" onClick={onLogin}>Sign in</button></span></div>
    </form>
  );
}
