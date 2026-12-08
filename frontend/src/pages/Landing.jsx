import { lazy, Suspense, useEffect, useState } from 'react';
import ThemeToggle from '../components/ThemeToggle.jsx';

const Truck3D = lazy(() => import('../components/Truck3D.jsx'));

const LOAD = '−18.0 °C safe band · 3 zones · live';

function Loader() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((v) => (v + 1) % (LOAD.length + 1)), 60);
    return () => clearInterval(id);
  }, []);
  return <p className="loader mono" aria-live="polite">Loading telemetry ({LOAD.slice(0, n)}<span className="caret">▍</span>)</p>;
}

const ZONES = [
  ['FRONT', '−19.2', 'Chiller air outlet'],
  ['MIDDLE', '−18.6', 'Cargo core'],
  ['REAR', '−17.9', 'Back door zone'],
];
const STATS = ['Live GPS', 'Three zones per truck', 'Alerts in seconds', 'CSV reports', 'Roles for admin, operator, viewer'];
const PRICING = [
  ['Starter', 'Price TBD', 'Small fleets getting started.'],
  ['Business', 'Price TBD', 'Growing fleets that need alerts and reports.'],
  ['Enterprise', 'Price TBD', 'Large fleets with custom onboarding.'],
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="site-nav">
        <a href="/welcome" className="brand"><span aria-hidden="true">❄</span> FrostGuard</a>
        <nav aria-label="Primary">
          <a href="#about">About</a>
          <a href="#zones">Zones</a>
          <a href="#pricing">Pricing</a>
          <a href="#contact">Contact</a>
        </nav>
        <div className="nav-actions">
          <ThemeToggle />
          <a className="btn btn-ghost" href="/login">Sign in</a>
        </div>
      </header>

      <section className="hero-pop">
        <Loader />
        <h1 className="display">Cold stays cold.<br /><em>Every truck. Every zone.</em></h1>
        <p className="lead">Real-time reefer monitoring for logistics teams. Know the moment cargo leaves the −18 °C band.</p>
        <div className="cta-row">
          <a className="btn btn-primary" href="#contact">Book a demo</a>
          <a className="btn btn-ghost" href="#zones">See how it works</a>
        </div>
        <Suspense fallback={<div className="truck-canvas skeleton" aria-hidden="true" />}>
          <Truck3D height={380} />
        </Suspense>
        <p className="hint">Drag the truck</p>
      </section>

      <div className="marquee" aria-hidden="true">
        <div className="marquee-track">
          {[...STATS, ...STATS].map((s, i) => <span key={i}>{s} <b>✦</b></span>)}
        </div>
      </div>

      <section id="zones" className="section">
        <p className="eyebrow mono">Three zones, one truck</p>
        <h2 className="display-2">The temperature that matters is in three places.</h2>
        <div className="zone-row">
          {ZONES.map(([name, t, sub]) => (
            <article className="zone-pop card" key={name}>
              <span className="mono zone-name">{name}</span>
              <span className="zone-temp mono">{t}<small>°C</small></span>
              <span className="muted">{sub}</span>
              <span className="pill ok">Within safe band</span>
            </article>
          ))}
        </div>
        <p className="muted small">Sample readings for illustration.</p>
      </section>

      <section id="about" className="section split">
        <div>
          <p className="eyebrow mono">Designed for the cold chain</p>
          <h2 className="display-2">Alerts before the damage, not after.</h2>
          <p className="lead">FrostGuard reads ESP32 sensors on every truck and flags a rise above −18 °C the moment it happens. Dispatch, drivers and clients all see the same live picture.</p>
        </div>
        <ul className="bullets">
          <li><b>Live map</b> of every truck and its route.</li>
          <li><b>Excursion alerts</b> with time, truck, zone and temperature.</li>
          <li><b>Reports</b> you can export as CSV for audits.</li>
          <li><b>Team roles</b> for admin, operator and viewer.</li>
        </ul>
      </section>

      <section id="pricing" className="section">
        <p className="eyebrow mono">Pricing</p>
        <h2 className="display-2">Pick a size. Grow when you need to.</h2>
        <div className="price-row">
          {PRICING.map(([name, price, blurb]) => (
            <article className="card price-card" key={name}>
              <h3>{name}</h3>
              <p className="price mono">{price}</p>
              <p className="muted">{blurb}</p>
              <a className="btn btn-ghost" href="#contact">Talk to sales</a>
            </article>
          ))}
        </div>
      </section>

      <section id="contact" className="section contact-pop">
        <h2 className="display-2">Let’s keep it cold together.</h2>
        <p className="lead">Email <a href="mailto:support@example.com">support@example.com</a> and we will reply within one business day.</p>
        <a className="btn btn-primary" href="mailto:support@example.com?subject=FrostGuard%20demo">Email us</a>
      </section>

      <footer className="site-footer">
        <nav aria-label="Legal">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/security">Security</a>
          <a href="/status">Status</a>
        </nav>
        <p className="muted small">© {new Date().getFullYear()} FrostGuard</p>
      </footer>
    </div>
  );
}
