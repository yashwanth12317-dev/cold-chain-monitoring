import { lazy, Suspense } from 'react';
import ThemeToggle from '../components/ThemeToggle.jsx';

const Truck3D = lazy(() => import('../components/Truck3D.jsx'));

const FEATURES = [
  ['Live GPS', 'See every refrigerated truck on a map, updated as it moves.'],
  ['Three-zone temperature', 'Front, middle and rear readings from ESP32 sensors, per vehicle.'],
  ['Instant excursion alerts', 'Know the moment cargo rises above the −18 °C safe band.'],
  ['Exportable reports', 'Download temperature and alert history as CSV for audits.'],
];
const USE_CASES = ['Dairy and ice-cream distributors', 'Cold-storage operators', 'Food and pharma logistics'];
const TIERS = [
  { name: 'Starter', price: 'Price TBD', blurb: 'For small fleets getting started.' },
  { name: 'Business', price: 'Price TBD', blurb: 'For growing fleets that need alerts and reports.' },
  { name: 'Enterprise', price: 'Price TBD', blurb: 'For large fleets with custom onboarding and SLAs.' },
];
const FAQ = [
  ['Which sensors do you support?', 'FrostGuard reads readings from ESP32-based sensors that post JSON to our telemetry API.'],
  ['Is my data secure?', 'All traffic runs over HTTPS. Stored data is encrypted at rest by our database provider.'],
  ['Can I try it before buying?', 'Contact us and we will set up a demo with sample trucks.'],
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="site-nav">
        <a href="/welcome" className="brand"><span aria-hidden="true">❄</span> FrostGuard</a>
        <nav aria-label="Primary">
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <a href="#faq">FAQ</a>
        </nav>
        <div className="nav-actions">
          <ThemeToggle />
          <a className="btn btn-ghost" href="/login">Sign in</a>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow mono">Cold-chain fleet monitoring</p>
          <h1>Every refrigerated truck. Every zone. Every degree.</h1>
          <p className="lead">
            FrostGuard tracks your reefer fleet in real time and alerts you the moment cargo rises above the −18 °C safe band.
          </p>
          <div className="cta-row">
            <a className="btn btn-primary" href="#contact">Book a demo</a>
            <a className="btn btn-ghost" href="/login">Sign in</a>
          </div>
        </div>
        <div className="hero-3d">
          <Suspense fallback={<div className="truck-canvas skeleton" aria-hidden="true" />}>
            <Truck3D />
          </Suspense>
          <p className="hint">Drag to rotate</p>
        </div>
      </section>

      <section id="features" className="section">
        <h2>Built for cold-chain operators</h2>
        <div className="grid4">
          {FEATURES.map(([t, d]) => (
            <article className="card feature" key={t}><h3>{t}</h3><p>{d}</p></article>
          ))}
        </div>
      </section>

      <section className="section">
        <h2>Who it is for</h2>
        <ul className="use-cases">{USE_CASES.map((u) => <li key={u} className="card">{u}</li>)}</ul>
        <p className="muted small">Customer logos appear here once customers approve them.</p>
      </section>

      <section id="pricing" className="section">
        <h2>Pricing</h2>
        <div className="grid3">
          {TIERS.map((t) => (
            <article className="card tier" key={t.name}>
              <h3>{t.name}</h3>
              <p className="price mono">{t.price}</p>
              <p className="muted">{t.blurb}</p>
              <a className="btn btn-ghost" href="#contact">Contact sales</a>
            </article>
          ))}
        </div>
      </section>

      <section id="faq" className="section">
        <h2>Frequently asked questions</h2>
        {FAQ.map(([q, a]) => (
          <details className="card faq" key={q}><summary>{q}</summary><p>{a}</p></details>
        ))}
      </section>

      <section id="contact" className="section">
        <h2>Contact us</h2>
        <p className="muted">Email <a href="mailto:support@example.com">support@example.com</a> and we will reply within one business day.</p>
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
