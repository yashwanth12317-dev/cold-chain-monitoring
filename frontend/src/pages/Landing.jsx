import { lazy, Suspense, useCallback, useState } from 'react';
import { motion } from 'framer-motion';
import ThemeToggle from '../components/ThemeToggle.jsx';
import Preloader from '../components/Preloader.jsx';
import Carousel3D from '../components/Carousel3D.jsx';
import RouteMap from '../components/RouteMap.jsx';
import Locator from '../components/Locator.jsx';
import ContactModal from '../components/ContactModal.jsx';
import CookieBanner from '../components/CookieBanner.jsx';

const Truck3D = lazy(() => import('../components/Truck3D.jsx'));

const SLIDES = [
  { tag: 'ZONE 01', title: 'Front zone', body: 'Chiller air outlet. Catches cooling faults first.', bg: 'linear-gradient(135deg,#0F3A57,#4FC3F7)' },
  { tag: 'ZONE 02', title: 'Middle zone', body: 'Cargo core. Shows the product temperature.', bg: 'linear-gradient(135deg,#12395A,#26C6DA)' },
  { tag: 'ZONE 03', title: 'Rear zone', body: 'Back door. Flags heat coming in when doors open.', bg: 'linear-gradient(135deg,#173B5C,#9FE9FF)' },
  { tag: 'ALERTS', title: 'Excursion alerts', body: 'Know the moment cargo rises above −18 °C.', bg: 'linear-gradient(135deg,#0B2A44,#2ECC71)' },
];
const WORDS = ['Cold', 'stays', 'cold.'];
const SUB = ['Every', 'truck.', 'Every', 'zone.'];

function Words({ items, delay = 0 }) {
  return items.map((w, i) => (
    <motion.span key={i} className="word"
      initial={{ opacity: 0, y: '60%', rotate: 4 }} animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ duration: 0.7, delay: delay + i * 0.08, ease: [0.2, 0.7, 0.2, 1] }}>{w}{' '}</motion.span>
  ));
}

export default function Landing() {
  const [ready, setReady] = useState(false);
  const [menu, setMenu] = useState(false);
  const [modal, setModal] = useState(false);
  const onDone = useCallback(() => setReady(true), []);
  const openModal = () => { setMenu(false); setModal(true); };

  return (
    <div className="landing">
      {!ready && <Preloader onDone={onDone} />}
      <header className="site-nav">
        <a href="/welcome" className="brand"><span aria-hidden="true">❄</span> FrostGuard</a>
        <nav aria-label="Primary">
          <a href="#collection">Product</a>
          <a href="#routes">Routes</a>
          <a href="#hubs">Hubs</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <div className="nav-actions">
          <ThemeToggle />
          <a className="btn btn-ghost hide-sm" href="/login">Sign in</a>
          <button type="button" className="btn btn-primary" onClick={openModal}>Contact us</button>
          <button type="button" className="burger" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}>Menu</button>
        </div>
      </header>

      {menu && (
        <div className="mobile-menu" role="dialog" aria-label="Menu">
          <button type="button" className="btn btn-ghost" onClick={() => setMenu(false)}>Close</button>
          <a href="#collection" onClick={() => setMenu(false)}>Product</a>
          <a href="#routes" onClick={() => setMenu(false)}>Routes</a>
          <a href="#hubs" onClick={() => setMenu(false)}>Hubs</a>
          <a href="#pricing" onClick={() => setMenu(false)}>Pricing</a>
          <a href="/login">Sign in</a>
          <button type="button" className="btn btn-primary" onClick={openModal}>Contact us</button>
        </div>
      )}

      <section className="hero-pop">
        <p className="eyebrow mono">Cold-chain fleet monitoring</p>
        <h1 className="display">
          <span className="line"><Words items={WORDS} delay={ready ? 0 : 0.2} /></span>
          <span className="line sub"><Words items={SUB} delay={0.5} /></span>
        </h1>
        <motion.p className="lead" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9, duration: 0.6 }}>
          Real-time reefer monitoring for logistics teams. Know the moment cargo leaves the −18 °C band.
        </motion.p>
        <div className="cta-row">
          <button type="button" className="btn btn-primary" onClick={openModal}>Book a demo</button>
          <a className="btn btn-ghost" href="#collection">Explore the product</a>
        </div>
        <Suspense fallback={<div className="truck-canvas skeleton" aria-hidden="true" />}>
          <Truck3D height={360} />
        </Suspense>
        <p className="hint">Drag the truck</p>
      </section>

      <section id="collection" className="section">
        <p className="eyebrow mono">Every truck, every zone</p>
        <h2 className="display-2">Every story demands a different view.</h2>
        <p className="lead">Three temperature zones per refrigerated truck, plus alerts that reach your team in seconds.</p>
        <Carousel3D items={SLIDES} />
      </section>

      <section id="routes" className="section route-section">
        <p className="eyebrow mono">Kongu region · live routes</p>
        <h2 className="display-2">Found across the routes that matter.</h2>
        <RouteMap />
        <p className="muted small">Hub positions and route shapes are illustrative.</p>
      </section>

      <section id="hubs" className="section">
        <p className="eyebrow mono">Where we run</p>
        <h2 className="display-2">Find the hubs on your route.</h2>
        <Locator />
      </section>

      <section className="section split">
        <div>
          <p className="eyebrow mono">Built for the cold chain</p>
          <h2 className="display-2">We create worlds you can take home.</h2>
          <p className="lead">FrostGuard reads ESP32 sensors on every truck and flags a rise above −18 °C the moment it happens. Dispatch, drivers and clients see the same live picture.</p>
        </div>
        <ul className="bullets">
          <li><b>Live map</b> of every truck and route.</li>
          <li><b>Excursion alerts</b> with time, truck, zone and temperature.</li>
          <li><b>CSV reports</b> for audits.</li>
          <li><b>Team roles</b> for admin, operator and viewer.</li>
        </ul>
      </section>

      <section id="pricing" className="section">
        <p className="eyebrow mono">Pricing</p>
        <h2 className="display-2">Pick a size. Grow when you need to.</h2>
        <div className="price-row">
          {[['Starter', 'Small fleets getting started.'], ['Business', 'Growing fleets that need alerts and reports.'], ['Enterprise', 'Large fleets with custom onboarding.']].map(([n, b]) => (
            <article className="card price-card" key={n}>
              <h3>{n}</h3>
              <p className="price mono">Price TBD</p>
              <p className="muted">{b}</p>
              <button type="button" className="btn btn-ghost" onClick={openModal}>Talk to sales</button>
            </article>
          ))}
        </div>
      </section>

      <section className="section contact-pop">
        <h2 className="display-2">Let’s build your next cold chain.</h2>
        <p className="lead">Designed to engage dispatchers. Crafted to be trusted.</p>
        <button type="button" className="btn btn-primary" onClick={openModal}>Start a project</button>
        <p className="muted small">Or email <a href="mailto:support@example.com">support@example.com</a></p>
      </section>

      <footer className="site-footer">
        <div><b>FrostGuard</b><p className="muted small">© {new Date().getFullYear()} FrostGuard</p></div>
        <nav aria-label="Legal">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/security">Security</a>
          <a href="/status">Status</a>
          <a href="/login">Sign in</a>
        </nav>
      </footer>

      <ContactModal open={modal} onClose={() => setModal(false)} />
      <CookieBanner />
    </div>
  );
}
