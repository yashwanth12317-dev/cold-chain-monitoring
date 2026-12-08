import { lazy, Suspense, useState } from 'react';
import ThemeToggle from '../components/ThemeToggle.jsx';

const TruckScene = lazy(() => import('../three/Scene.jsx'));
const SHOWCASE = { vid: 'TN-38-CB-4721', entry: { temp_rear: -18.9, temp_mid: -19.6, temp_front: -20.4, route_color: '#0A8FB8' } };

export default function Login() {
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
    <div className="login-page">
      <header className="login-top">
        <a href="/login" className="brand"><span aria-hidden="true">❄</span> FrostGuard</a>
        <ThemeToggle />
      </header>
      <main className="login-grid">
        <section className="login-visual" aria-label="Truck preview">
          <Suspense fallback={<div className="truck-canvas skeleton" aria-hidden="true">Building truck…</div>}>
            <TruckScene vid={SHOWCASE.vid} entry={SHOWCASE.entry} camera={[-9.5, 4.2, 9]} fov={40} doorsOpen={false} />
          </Suspense>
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
