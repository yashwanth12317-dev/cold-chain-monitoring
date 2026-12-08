import { useRef, useState } from 'react';

// Tilting 3D cards with ‹ › arrows and a counter, like the reference site's collection slider.
export default function Carousel3D({ items }) {
  const [i, setI] = useState(0);
  const total = items.length;
  const go = (d) => setI((v) => (v + d + total) % total);
  return (
    <div className="carousel">
      <div className="carousel-stage">
        {items.map((it, k) => (
          <Tilt key={it.title} active={k === i} item={it} />
        ))}
      </div>
      <div className="carousel-ctrl">
        <button type="button" className="round" onClick={() => go(-1)} aria-label="Previous">‹</button>
        <span className="mono count">{String(i + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}</span>
        <button type="button" className="round" onClick={() => go(1)} aria-label="Next">›</button>
      </div>
    </div>
  );
}

function Tilt({ item, active }) {
  const ref = useRef(null);
  const onMove = (e) => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-y * 14).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(x * 18).toFixed(2)}deg`);
  };
  const onLeave = () => {
    const el = ref.current; if (!el) return;
    el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg');
  };
  return (
    <div className={`tilt-wrap ${active ? 'is-active' : ''}`} aria-hidden={!active}>
      <article ref={ref} className="tilt card3d" onMouseMove={onMove} onMouseLeave={onLeave}>
        <div className="tilt-art" style={{ background: item.bg }}><span className="mono">{item.tag}</span></div>
        <h3>{item.title}</h3>
        <p className="muted">{item.body}</p>
      </article>
    </div>
  );
}
