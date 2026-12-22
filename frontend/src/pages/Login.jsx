import { useEffect, useRef, useState } from 'react';
import Film from '../story/Film.jsx';
import '../story/story.css';

const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => t * t * (3 - 2 * t);
const seg = (t, a, b) => ease(clamp((t - a) / (b - a)));
// Timeline in seconds: truck at night, the camera rises into the live map (from MAP), the film ends (FILM), the form fades in.
const MAP = 4.5, FILM = 8.75, END = 9.5;
const WAIT = 7; // seconds without a moving picture (slow connection) before the form opens anyway
const CAPTIONS = [
  [0, 2, 'Your cold chain, on the move.', 'Refrigerated trucks, watched day and night'],
  [2.2, 4.5, 'Every degree. Every kilometre.', 'Front, middle and rear sensors, live'],
];

export default function Login() {
  // The create-account address opens straight on the form, without the film.
  const [reduced] = useState(() => location.pathname === '/signup' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [open, setOpen] = useState(reduced); // the form is up
  const R = useRef({});
  const videoRef = useRef(null);
  const skipped = useRef(false);
  const skip = useRef(() => { skipped.current = true; }).current;

  useEffect(() => {
    if (reduced) return undefined;
    let raf, t = 0, stuck = 0, seen = -1, prev = performance.now();
    const set = (k, st) => { const el = R.current[k]; if (el) Object.assign(el.style, st); };
    const apply = () => {
      set('shade', { opacity: 1 - seg(t, MAP, MAP + 0.5) });
      CAPTIONS.forEach(([from, to], i) => {
        const up = from ? seg(t, from, from + 0.4) : 1;
        set('cap' + i, { opacity: up * (1 - seg(t, to - 0.4, to)), transform: `translateY(${(1 - up) * 18}px)` });
      });
      set('bar', { transform: `scaleX(${clamp(t / FILM)})` });
      const form = seg(t, FILM, END);
      // the film's map has its own FrostGuard bar, so ours steps aside for it
      set('brand', { opacity: Math.max(1 - seg(t, MAP, MAP + 0.5), form) });
      set('login', { opacity: form, transform: `translateY(${(1 - form) * 24}px)`, visibility: form > 0 ? 'visible' : 'hidden' });
    };
    const loop = (now) => {
      const v = videoRef.current, dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      if (skipped.current && t < FILM) { t = FILM; v?.pause(); }
      if (t < FILM) {
        // The film is the clock. If it stops for long, open the form instead of keeping people waiting.
        const at = v?.ended ? FILM : v?.currentTime || 0;
        stuck = at === seen ? stuck + dt : 0;
        seen = at;
        t = stuck > WAIT ? FILM : Math.max(t, at);
      } else t += dt;
      apply();
      if (t < END) raf = requestAnimationFrame(loop);
      else setOpen(true); // nothing moves after this, so the loop ends
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [reduced]);

  const ref = (k) => (el) => { R.current[k] = el; };
  return (
    <div className="story">
      <div className="story-stage">
        {!reduced && (
          <>
            <div className="layer"><Film videoRef={videoRef} onBlocked={skip} /></div>
            <div className="layer film-shade" ref={ref('shade')} />
            {CAPTIONS.map(([, , h, s], i) => <div key={h} className="caption" ref={ref('cap' + i)}><h2>{h}</h2><p>{s}</p></div>)}
            {!open && <div className="story-bar"><i ref={ref('bar')} /></div>}
          </>
        )}
        <header className="login-top story-top">
          <a href="/login" className="brand" ref={ref('brand')}><span className="brand-mark" aria-hidden="true">❄</span><span>Frost<b>Guard</b></span></a>
        </header>
        {!open && <button type="button" className="skip" onClick={skip}>Skip intro</button>}
        <div className="layer login-layer" ref={ref('login')} style={reduced ? undefined : { opacity: 0, visibility: 'hidden' }}>
          <LoginBody />
        </div>
      </div>
    </div>
  );
}

function LoginBody() {
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [mode, setMode] = useState(() => (location.pathname === '/signup' ? 'signup' : 'login')); // login | signup
  const go = (m) => { setMode(m); setError(''); setPw(''); history.replaceState(null, '', m === 'signup' ? '/signup' : '/login'); };

  const enter = (next) => {
    const open = () => window.location.assign(next);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { open(); return; }
    try { sessionStorage.setItem('fg-arrive', '1'); } catch (err) { /* private mode */ }
    setLeaving(true); setTimeout(open, 700);
  };

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!id.trim() || !pw) { setError('Enter your Gmail or login ID, and your password.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: id.trim(), password: pw }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) { enter(data.next || '/'); return; }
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
          <img className="login-hero" src="/static/app/intro/intro_login.webp" alt="FrostGuard refrigerated truck on a night highway" decoding="async" />
        </section>
        <section className="login-card-wrap">
          {mode !== 'login' ? <SignUp onDone={() => enter('/')} onLogin={() => go('login')} /> :
          <form className="card login-card" onSubmit={submit} noValidate>
            <h1>Sign in to FrostGuard</h1>
            <p className="muted">Live GPS and temperature monitoring for refrigerated trucks.</p>
            {error && <div role="alert" className="login-error">{error}</div>}
            <label htmlFor="login-id">Gmail or login ID</label>
            <input id="login-id" name="username" autoComplete="username" autoCapitalize="none" spellCheck="false" value={id}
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

// Creates an account and signs it in.
function SignUp({ onDone, onLogin }) {
  const [v, setV] = useState({ name: '', email: '', password: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null); // { field, message }
  const set = (k) => (e) => { setV({ ...v, [k]: e.target.value }); setErr((x) => (x?.field === k ? null : x)); };
  async function submit(e) {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const r = await fetch('/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) onDone();
      else setErr({ field: j.field, message: j.message || 'That did not work. Try again.' });
    } catch (x) { setErr({ message: 'Cannot reach FrostGuard. Check your connection and try again.' }); } finally { setBusy(false); }
  }
  const say = (k, hint) => (err?.field === k ? <p id={`su-${k}-h`} className="login-hint bad">{err.message}</p> : hint && <p id={`su-${k}-h`} className="login-hint">{hint}</p>);
  const bind = (k) => ({ id: `su-${k}`, name: k, value: v[k], onChange: set(k), className: 'field', 'aria-invalid': err?.field === k, 'aria-describedby': `su-${k}-h` });
  return (
    <form className="card login-card" onSubmit={submit} noValidate>
      <h1>Create an account</h1>
      <p className="muted">Use your Gmail address and you can start right away.</p>
      {err && !err.field && <div role="alert" className="login-error">{err.message}</div>}
      <label htmlFor="su-name">Your name</label>
      <input {...bind('name')} autoComplete="name" autoFocus />{say('name')}
      <label htmlFor="su-email">Gmail address</label>
      <input {...bind('email')} type="email" autoComplete="username" autoCapitalize="none" spellCheck="false" />{say('email')}
      <label htmlFor="su-password">New password for FrostGuard</label>
      <div className="pw-wrap">
        <input {...bind('password')} type={show ? 'text' : 'password'} autoComplete="new-password" />
        <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
      </div>{say('password', 'At least 8 characters. Do not use your Gmail password.')}
      <button className="btn btn-primary wide" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      <div className="login-links"><span>Already have an account? <button type="button" className="linkish" onClick={onLogin}>Sign in</button></span></div>
    </form>
  );
}
