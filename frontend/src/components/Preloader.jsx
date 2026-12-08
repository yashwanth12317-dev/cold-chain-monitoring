import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// Counter preloader like the reference site: counts up, then reveals the headline.
export default function Preloader({ onDone }) {
  const [n, setN] = useState(0);
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (reduced) { onDone(); return; }
    let v = 0;
    const id = setInterval(() => {
      v += 4;
      setN(Math.min(100, v));
      if (v >= 100) { clearInterval(id); setTimeout(onDone, 350); }
    }, 28);
    return () => clearInterval(id);
  }, [onDone, reduced]);
  return (
    <AnimatePresence>
      <motion.div className="preloader" role="status" aria-live="polite"
        initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.6 } }}>
        <p className="preloader-text">Loading ({String(n).padStart(3, '0')}) your fleet telemetry</p>
      </motion.div>
    </AnimatePresence>
  );
}
