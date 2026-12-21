import { useEffect } from 'react';

// Night-drive film: rendered in Blender (blender/cinematic_scene.py), encoded as one H.264 video.
// A <video> is decoded by the GPU, so it stays smooth where drawing 96 stills in JavaScript stuttered.
const BASE = '/static/app/intro/';
const pick = () => (typeof window !== 'undefined' && Math.max(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio || 1, 2) > 1500 ? 'film_720.mp4' : 'film_480.mp4');

export default function Film({ videoRef, onReady, onPlaying, label = 'FrostGuard reefer truck driving at night' }) {
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return undefined;
    let done = false;
    const ready = () => { if (!done) { done = true; onReady?.(); } };
    const playing = () => onPlaying?.(true);
    const stalled = () => onPlaying?.(false);
    v.addEventListener('canplaythrough', ready);
    v.addEventListener('playing', playing);
    v.addEventListener('waiting', stalled);
    if (v.readyState >= 4) ready();
    // Safari Low Power Mode can block autoplay; the page then falls back to its own clock.
    const p = v.play();
    if (p && p.catch) p.catch(() => { ready(); onPlaying?.(false); });
    const t = setTimeout(ready, 6000); // never wait forever on a slow connection
    return () => { clearTimeout(t); v.removeEventListener('canplaythrough', ready); v.removeEventListener('playing', playing); v.removeEventListener('waiting', stalled); };
  }, [videoRef, onReady, onPlaying]);
  return (
    <video ref={videoRef} className="film" src={BASE + pick()} poster={BASE + 'poster.webp'}
      muted playsInline preload="auto" disablePictureInPicture aria-label={label} />
  );
}
