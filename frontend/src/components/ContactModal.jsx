import { useEffect, useRef, useState } from 'react';

// Contact dialog. Submitting opens the user's email app (no backend endpoint yet).
export default function ContactModal({ open, onClose }) {
  const dlg = useRef(null);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    const d = dlg.current; if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = ['Name: ' + f.get('name'), 'Company: ' + f.get('company'), 'Email: ' + f.get('email'),
      'Phone: ' + f.get('phone'), 'Fleet size: ' + f.get('fleet'), '', f.get('message')].join('\n');
    window.location.href = `mailto:support@example.com?subject=${encodeURIComponent('FrostGuard enquiry')}&body=${encodeURIComponent(body)}`;
    setSent(true);
  }
  return (
    <dialog ref={dlg} className="modal" onClose={onClose} aria-labelledby="modal-title">
      <button type="button" className="modal-x" aria-label="Close" onClick={onClose}>×</button>
      {sent ? (
        <div className="modal-body">
          <h2 id="modal-title" className="display-3">Thanks — your email app should open.</h2>
          <p className="muted">If it did not, write to support@example.com and we will reply within one business day.</p>
          <button className="btn btn-primary" type="button" onClick={onClose}>Close</button>
        </div>
      ) : (
        <form className="modal-body" onSubmit={submit}>
          <h2 id="modal-title" className="display-3">Tell us about your fleet.</h2>
          <p className="muted">We reply within one business day.</p>
          <div className="form-grid">
            <label>Your name<input name="name" required autoComplete="name" /></label>
            <label>Company<input name="company" autoComplete="organization" /></label>
            <label>Work email<input name="email" type="email" required autoComplete="email" /></label>
            <label>Phone<input name="phone" type="tel" autoComplete="tel" /></label>
            <label className="full">Number of refrigerated trucks<input name="fleet" inputMode="numeric" /></label>
            <label className="full">Tell us about your cold chain<textarea name="message" rows="4" /></label>
          </div>
          <button className="btn btn-primary" type="submit">Let’s talk</button>
        </form>
      )}
    </dialog>
  );
}
