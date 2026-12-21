import { useEffect, useRef } from 'react';

// Film player: frames rendered in Blender (blender/cinematic_scene.py), drawn to a canvas.
// progressRef.current (0…1) picks the frame. Frames stream in after the first one, nearest loaded frame is shown.
export const FILM_FRAMES = 96;
const src = (i, w) => `/static/app/intro/${w}/f_${String(i + 1).padStart(4, '0')}.webp`;

export default function Film({ progressRef, onReady, label = 'FrostGuard reefer truck driving at night' }) {
  const canvas = useRef(null);
  useEffect(() => {
    const cv = canvas.current; const ctx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth * dpr > 1100 ? 1600 : 960;
    const imgs = new Array(FILM_FRAMES).fill(null);
    let alive = true, raf, drawn = -1, size = '';
    const load = (i) => new Promise((res) => {
      const im = new Image(); im.decoding = 'async';
      im.onload = () => { if (alive) imgs[i] = im; res(); }; im.onerror = () => res();
      im.src = src(i, w);
    });
    (async () => {
      await load(0);
      // coarse pass first (every 8th frame) so playback looks right early, then fill the gaps
      const coarse = [...Array(FILM_FRAMES).keys()].filter((i) => i && i % 8 === 0);
      await Promise.all(coarse.map(load));
      if (alive && onReady) onReady();
      const rest = [...Array(FILM_FRAMES).keys()].filter((i) => i % 8 !== 0);
      for (let k = 0; k < rest.length && alive; k += 6) await Promise.all(rest.slice(k, k + 6).map(load));
    })();
    const loop = () => {
      const want = Math.round(Math.min(1, Math.max(0, progressRef.current || 0)) * (FILM_FRAMES - 1));
      let j = -1;
      for (let d = 0; d < FILM_FRAMES; d++) { if (imgs[want - d]) { j = want - d; break; } if (imgs[want + d]) { j = want + d; break; } }
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr), sz = `${W}x${H}`;
      if (sz !== size) { cv.width = W; cv.height = H; size = sz; drawn = -1; }
      if (j >= 0 && j !== drawn) {
        const im = imgs[j], s = Math.max(W / im.naturalWidth, H / im.naturalHeight);
        const dw = im.naturalWidth * s, dh = im.naturalHeight * s;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(im, (W - dw) / 2, (H - dh) / 2, dw, dh);
        drawn = j;
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [progressRef, onReady]);
  return <canvas ref={canvas} className="film" role="img" aria-label={label} />;
}
