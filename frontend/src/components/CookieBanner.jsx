import { useState } from 'react';

// Consent banner. The choice is stored on this device.
export default function CookieBanner() {
  const [show, setShow] = useState(() => {
    try { return !localStorage.getItem('fg-cookies'); } catch (e) { return true; }
  });
  if (!show) return null;
  const choose = (v) => { try { localStorage.setItem('fg-cookies', v); } catch (e) { /* ignore */ } setShow(false); };
  return (
    <div className="cookie" role="region" aria-label="Cookie consent">
      <p><b>We use cookies.</b> Necessary cookies keep sign-in working. With your consent we also use analytics cookies. See our <a href="/privacy">privacy policy</a>.</p>
      <div className="cookie-actions">
        <button type="button" className="btn btn-ghost" onClick={() => choose('rejected')}>Reject all</button>
        <button type="button" className="btn btn-primary" onClick={() => choose('accepted')}>Accept all</button>
      </div>
    </div>
  );
}
