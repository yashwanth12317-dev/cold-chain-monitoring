import { useEffect, useId, useRef, useState } from 'react';
import { HoldButton } from '../console/motion.jsx';
import './forms.css';

// Sends one change. Resolves to the answer, or throws { message, field }.
export async function send(method, url, body) {
  let r;
  try {
    r = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw { message: 'Cannot reach FrostGuard. Check your connection and try again.' }; }
  if (r.status === 401) { window.location.assign('/login?next=' + encodeURIComponent(location.pathname)); throw { message: 'Sign in again to continue.' }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw { message: j.message || 'That did not work. Try again.', field: j.field };
  return j;
}

// Holds a form's values, its error and its busy state. The server checks everything and names the field at fault.
export function useForm(initial) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const root = useRef(null);
  const set = (key, val) => { setV((o) => ({ ...o, [key]: typeof val === 'function' ? val(o[key]) : val })); setErr((e) => (e?.field === key ? null : e)); };
  const run = async (work) => {
    if (busy) return;
    setBusy(true); setErr(null);
    try { await work(); } catch (e) { setErr({ message: e.message || 'That did not work. Try again.', field: e.field }); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!err || !root.current) return;
    const el = err.field && root.current.querySelector(`[name="${err.field}"]`);
    (el || root.current.querySelector('.fg-alert'))?.scrollIntoView({ block: 'center' });
    el?.focus({ preventScroll: true });
  }, [err]);
  const bind = (key) => ({ name: key, value: v[key], onChange: (e) => set(key, e.target.value), error: err?.field === key ? err.message : '' });
  // An error for a field that is not on screen still has to be shown somewhere.
  const general = err && !(err.field && root.current?.querySelector(`[name="${err.field}"]`)) ? err.message : '';
  return { v, set, bind, err, general, busy, run, root };
}

export function Field({ label, hint, error, as: Tag = 'input', children, className = '', ...rest }) {
  const id = useId();
  return (
    <div className={`fg-f ${error ? 'bad' : ''} ${className}`}>
      <label htmlFor={id}>{label}</label>
      <Tag id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-h` : undefined} {...rest}>{children}</Tag>
      {(error || hint) && <p id={`${id}-h`}>{error || hint}</p>}
    </div>
  );
}

// Side sheet on desktop, full-height sheet on phones. A native dialog keeps focus inside and closes on Escape.
export default function Sheet({ title, form, onClose, onSubmit, save, saving = 'Saving…', remove, children }) {
  const dlg = useRef(null);
  useEffect(() => { const d = dlg.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={dlg} className="fg-sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === dlg.current) onClose(); }}>
      <form ref={form.root} noValidate onSubmit={(e) => { e.preventDefault(); form.run(onSubmit); }}>
        <header><h2>{title}</h2><button type="button" className="x" onClick={onClose} aria-label="Close without saving">×</button></header>
        <div className="fg-body">
          {form.general && <div className="fg-alert" role="alert">{form.general}</div>}
          {children}
          {remove && <div className="fg-remove"><p>{remove.note}</p><HoldButton tone="danger" label={`Hold to ${remove.label}`} holding="Keep holding…" done={remove.done || 'Removed'} ms={1200} onConfirm={async () => { let ok = false; await form.run(async () => { await remove.run(); ok = true; }); return ok; }}>{`Hold to ${remove.label}`}</HoldButton></div>}
        </div>
        <footer><button type="button" className="pill" onClick={onClose}>{save ? 'Cancel' : 'Close'}</button>{save && <button type="submit" className="pill go" disabled={form.busy}>{form.busy ? saving : save}</button>}</footer>
      </form>
    </dialog>
  );
}
