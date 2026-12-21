// FrostGuard motion kit. Rules: transform + opacity only, enters ease-out ~250ms,
// exits faster (~75%), springs where the user can interrupt, reduced motion respected by MotionConfig.
import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useSpring, useTransform, useVelocity } from 'framer-motion';

export const EASE_OUT = [0.23, 1, 0.32, 1];
const fine = () => typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

/* ------------------------------------------------------------ Magnetic: leans toward the cursor */
export function Magnetic({ children, strength = 0.28, className = '' }) {
  const ref = useRef(null);
  const x = useMotionValue(0), y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 320, damping: 18, mass: 0.35 });
  const sy = useSpring(y, { stiffness: 320, damping: 18, mass: 0.35 });
  const move = (e) => {
    if (e.pointerType !== 'mouse' || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    x.set((e.clientX - (r.left + r.width / 2)) * strength);
    y.set((e.clientY - (r.top + r.height / 2)) * strength);
  };
  const leave = () => { x.set(0); y.set(0); };
  return <motion.span ref={ref} className={`mag ${className}`} style={{ x: sx, y: sy }} onPointerMove={move} onPointerLeave={leave}>{children}</motion.span>;
}

/* ------------------------------------------------------------ Hold to confirm / hold to delete */
export function HoldButton({ onConfirm, children, holding = 'Keep holding…', done = 'Done', ms = 1100, tone = 'go', disabled = false, className = '', label }) {
  const p = useMotionValue(0);
  const [st, setSt] = useState('idle'); // idle | holding | done
  const ctl = useRef(null), stRef = useRef('idle');
  const set = (s) => { stRef.current = s; setSt(s); };
  const start = () => {
    if (disabled || stRef.current !== 'idle') return;
    set('holding');
    ctl.current = animate(p, 1, {
      duration: (ms / 1000) * (1 - p.get()), ease: 'linear',
      onComplete: async () => {
        set('done'); navigator.vibrate?.(18);
        let ok = true;
        try { ok = (await onConfirm?.()) !== false; } catch (e) { ok = false; }
        if (!ok) { set('idle'); animate(p, 0, { duration: 0.2, ease: 'easeIn' }); }
      },
    });
  };
  const cancel = () => {
    if (stRef.current !== 'holding') return;
    ctl.current?.stop(); set('idle');
    animate(p, 0, { duration: 0.18, ease: 'easeIn' });
  };
  const key = (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } };
  const keyUp = (e) => { if (e.key === ' ' || e.key === 'Enter') cancel(); };
  const text = st === 'holding' ? holding : st === 'done' ? done : children;
  const clip = useTransform(p, (v) => `inset(0 ${(100 - v * 100).toFixed(2)}% 0 0)`);
  return (
    <motion.button type="button" className={`hold ${tone} ${st} ${className}`} disabled={disabled}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); start(); }}
      onPointerUp={cancel} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={key} onKeyUp={keyUp} onContextMenu={(e) => e.preventDefault()}
      whileTap={{ scale: 0.97 }} aria-label={label} aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={st} className="hold-txt" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }} transition={{ duration: 0.2, ease: EASE_OUT }}>
          {text}
        </motion.span>
      </AnimatePresence>
      {/* the filled part carries its own copy of the label so text stays readable on both sides */}
      <motion.span className="hold-fill" style={{ clipPath: clip }} aria-hidden="true"><span>{text}</span></motion.span>
    </motion.button>
  );
}

/* ------------------------------------------------------------ Button → progress bar (0 to 100) */
// `run(setPct)` does the work and reports progress; the button turns into a bar with the number.
export function ProgressButton({ run, children, done = 'Done', className = '', tone = '' }) {
  const [st, setSt] = useState('idle'); // idle | run | done | err
  const pct = useMotionValue(0);
  const smooth = useSpring(pct, { stiffness: 140, damping: 24 });
  const scaleX = useTransform(smooth, (v) => v / 100);
  const [num, setNum] = useState(0);
  useEffect(() => smooth.on('change', (v) => setNum(Math.round(v))), [smooth]);
  const go = async () => {
    if (st === 'run') return;
    pct.jump(0); smooth.jump(0); setSt('run');
    try {
      await run((v) => pct.set(Math.max(pct.get(), Math.min(100, v))));
      pct.set(100); setSt('done');
      setTimeout(() => { setSt('idle'); pct.jump(0); smooth.jump(0); }, 1500);
    } catch (e) {
      setSt('err'); setTimeout(() => setSt('idle'), 1800);
    }
  };
  return (
    <motion.button type="button" className={`pbtn ${tone} ${st} ${className}`} onClick={go} whileTap={st === 'idle' ? { scale: 0.97 } : undefined} aria-busy={st === 'run'}>
      <AnimatePresence mode="popLayout" initial={false}>
        {st === 'run' || st === 'done' ? (
          <motion.span key="bar" className="pbar" initial={{ opacity: 0, scaleY: 0.4 }} animate={{ opacity: 1, scaleY: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }} transition={{ duration: 0.25, ease: EASE_OUT }}>
            <span className="ptrack"><motion.i style={{ scaleX }} /></span>
            <b className="pnum mono" role="status">{st === 'done' ? done : `${num}%`}</b>
          </motion.span>
        ) : (
          <motion.span key="lab" className="plab" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }} transition={{ duration: 0.22, ease: EASE_OUT }}>
            {st === 'err' ? 'Failed — try again' : children}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

// For work that gives no real progress: creeps toward 90% until the work ends.
export function creep(setPct, ms = 6000) {
  const t0 = performance.now();
  const i = setInterval(() => setPct(90 * (1 - Math.exp(-(performance.now() - t0) / (ms / 2.3)))), 80);
  return () => clearInterval(i);
}

// Download a file with real byte progress.
export async function downloadWithProgress(url, filename, setPct) {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok || !r.body) throw new Error('download failed');
  const total = +r.headers.get('Content-Length') || 0;
  const reader = r.body.getReader(); const parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    setPct(total ? (got / total) * 100 : Math.min(95, got / 4000));
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(parts, { type: 'text/csv' })); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ------------------------------------------------------------ Tab glide */
export function GlideTabs({ id, items, value, onChange, className = '', role = 'tablist', badge, magnetic = false, label }) {
  return (
    <div className={`seg glide-seg ${className}`} role={role} aria-label={label}>
      {items.map(([k, n]) => {
        const on = value === k;
        const btn = (
          <button key={k} type="button" className={on ? 'on' : ''} role={role === 'tablist' ? 'tab' : undefined} aria-selected={role === 'tablist' ? on : undefined} aria-current={role !== 'tablist' && on ? 'page' : undefined} onClick={() => onChange(k)}>
            {on && <motion.span layoutId={`glide-${id}`} className="glide" transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.8 }} />}
            <span className="glide-t">{n}{badge?.(k)}</span>
          </button>
        );
        return magnetic ? <Magnetic key={k} strength={0.18}>{btn}</Magnetic> : btn;
      })}
    </div>
  );
}

/* ------------------------------------------------------------ Origin-aware popover */
// Scales out of the point it came from (the trigger, or a clicked map pin).
export const OriginPop = forwardRef(function OriginPop({ origin, className = '', children, ...rest }, fwd) {
  const ref = useRef(null);
  const [o, setO] = useState('50% 0%');
  useLayoutEffect(() => {
    const el = ref.current; if (!el || !origin) return;
    const r = el.getBoundingClientRect();
    const pt = typeof origin === 'function' ? origin() : origin;
    if (pt) setO(`${pt.x - r.left}px ${pt.y - r.top}px`);
  }, [origin]);
  return (
    <motion.div ref={(n) => { ref.current = n; if (typeof fwd === 'function') fwd(n); else if (fwd) fwd.current = n; }}
      className={className} style={{ transformOrigin: o }}
      initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.14, ease: 'easeIn' } }}
      transition={{ type: 'spring', stiffness: 520, damping: 34, mass: 0.7 }} {...rest}>
      {children}
    </motion.div>
  );
});

/* ------------------------------------------------------------ Search that expands when clicked */
export function SearchExpand({ value, onChange, placeholder = 'Search' }) {
  const [open, setOpen] = useState(!!value);
  const input = useRef(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  return (
    <motion.div className={`sx ${open ? 'open' : ''}`} layout transition={{ type: 'spring', stiffness: 420, damping: 36 }}
      onClick={() => !open && setOpen(true)}>
      <motion.button layout="position" type="button" className="sx-ico" aria-label={open ? 'Search' : 'Open search'} aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen(true); input.current?.focus(); }}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 20 20" /></svg>
      </motion.button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.input key="in" ref={input} type="search" value={value} placeholder={placeholder} aria-label={placeholder}
            initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.08, duration: 0.2 } }} exit={{ opacity: 0, transition: { duration: 0.1 } }}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') { onChange(''); setOpen(false); } }}
            onBlur={() => { if (!value) setOpen(false); }} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && value && (
          <motion.button key="x" type="button" className="sx-x" aria-label="Clear search" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.1 } }}
            onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(''); input.current?.focus(); }}>×</motion.button>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* ------------------------------------------------------------ Velocity tilt */
// Tilts with how fast the pointer moves across it, then springs flat.
export function VelocityTilt({ children, max = 9, className = '' }) {
  const mx = useMotionValue(0), my = useMotionValue(0.5);
  const vx = useVelocity(mx);
  const rotY = useSpring(useTransform(vx, [-1600, 0, 1600], [-max, 0, max], { clamp: true }), { stiffness: 200, damping: 18 });
  const rotX = useSpring(useTransform(my, [0, 1], [max * 0.45, -max * 0.45]), { stiffness: 200, damping: 20 });
  const [on] = useState(fine);
  const move = (e) => {
    if (!on || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set(e.clientX); my.set((e.clientY - r.top) / r.height);
  };
  const leave = () => my.set(0.5);
  return (
    <motion.div className={`vtilt ${className}`} style={on ? { rotateX: rotX, rotateY: rotY, transformPerspective: 900 } : undefined} onPointerMove={move} onPointerLeave={leave}>
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------ Skeleton handoff */
// Skeleton holds the space; when data lands it fades out fast and the real content rises in.
export function Handoff({ ready, skeleton, children, className = '' }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {ready ? (
        <motion.div key="real" className={className} initial="hide" animate="show" variants={{ hide: {}, show: { transition: { staggerChildren: 0.04 } } }}>
          {children}
        </motion.div>
      ) : (
        <motion.div key="skel" className={className} initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.16, ease: 'easeIn' } }} aria-busy="true" aria-label="Loading">
          {skeleton}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
export const handItem = { hide: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE_OUT } } };
export const Skel = ({ className = '', style }) => <span className={`skel ${className}`} style={style} aria-hidden="true" />;
