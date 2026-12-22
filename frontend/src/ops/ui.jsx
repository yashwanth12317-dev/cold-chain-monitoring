import { Component, useEffect, useRef, useState } from 'react';
import { LEVEL, clock } from './facts.js';
import { toast } from './nav.js';

const PATHS = {
  brand: 'M10 13.5V5.5a2 2 0 1 1 4 0v8a4 4 0 1 1-4 0zM12 10v6',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14',
  // a chip with pins: the sensor behind a reading
  source: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  ok: 'M5 12.5l4.5 4.5L19 7.5', warn: 'M12 4 21 20H3zM12 10v4.5M12 17v.5', crit: 'M12 5v9M12 18v.5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5',
};
export const Icon = ({ name, size = 18 }) => <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;

export const Status = ({ level, children }) => <span className={`status ${level}`}><Icon name={level} size={14} />{children || LEVEL[level]}</span>;
export const Sample = ({ children = 'Sample data' }) => <span className="sample">{children}</span>;
export const Bar = ({ value, label }) => <span className="fill" role="img" aria-label={label || `${value}%`}><i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></span>;
export const Skeleton = ({ rows = 6, height = 52 }) => <div className="skeleton" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} style={{ height }} />)}</div>;

/* The sensor icon on a truck or room. It opens the source details. */
export const SourceButton = ({ of, onClick }) => <button type="button" className="b icon-b" onClick={onClick} aria-label={`Sensor details for ${of}`} title="Sensor details"><Icon name="source" /></button>;

/* Shown when readings cannot load. With old readings on the page it is a strip above them. */
export function LoadError({ live, what }) {
  if (!live.error) return null;
  return (
    <div className={`problem ${live.data ? '' : 'big'}`} role="alert">
      <div><b>{live.data ? 'Connection lost' : `${what} could not load`}</b><span>{live.data ? `Showing readings from ${clock(live.at / 1000)}.` : 'The server did not answer. Check your connection, then retry.'}</span></div>
      <button type="button" className="b" onClick={live.reload} disabled={live.busy}>{live.busy ? 'Trying…' : 'Retry'}</button>
    </div>
  );
}

export class PageGuard extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="page"><div className="problem big" role="alert"><div><b>This page could not open</b><span>Part of the site did not load. Retry to load it again.</span></div><button type="button" className="b" onClick={() => location.reload()}>Retry</button></div></main>;
  }
}

/* Side panel. A native dialog keeps the keyboard inside it and closes on Escape. */
export function Panel({ title, sub, small, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={`panel ${small ? 'small' : ''}`} aria-label={title} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="panel-in">
        <header><div><h2>{title}</h2>{sub}</div><button type="button" className="b icon-b" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
        <div className="panel-body">{children}</div>
      </div>
    </dialog>
  );
}

export const Facts = ({ rows }) => <dl className="facts">{rows.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

/* Asks once before a step that is hard to undo. `run` returns false if it did not work. */
export function ConfirmButton({ children, ask, yes, run, label }) {
  const [step, setStep] = useState('idle'); // idle | ask | busy | failed
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const go = async () => { setStep('busy'); let ok = false; try { ok = (await run()) !== false; } catch (e) { /* shown below */ } if (alive.current) setStep(ok ? 'idle' : 'failed'); };
  if (step === 'idle') return <button type="button" className="b danger" onClick={() => setStep('ask')} aria-label={label}>{children}</button>;
  return (
    <span className="confirm" role="group" aria-label={ask}>
      <span role="status">{step === 'failed' ? 'That did not work.' : ask}</span>
      <button type="button" className="b danger solid" autoFocus disabled={step === 'busy'} onClick={go}>{step === 'busy' ? 'Working…' : step === 'failed' ? 'Try again' : yes}</button>
      <button type="button" className="b" disabled={step === 'busy'} onClick={() => setStep('idle')}>Cancel</button>
    </span>
  );
}

export const Choice = ({ label, items, value, onChange }) => <div className="choice" role="group" aria-label={label}>{items.map(([k, n]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => (value === k ? toast(`Already showing: ${n}`) : onChange(k))}>{n}</button>)}</div>;
