import { useEffect, useState } from 'react';

// Intro film: the truck at night, then the live map. H.264, because every phone and laptop decodes it in hardware.
// An upright phone only ever sees the middle of a wide film, so it gets a copy cut to that part (less than half the size).
const BASE = '/static/app/intro/';
const pick = () => BASE + (window.innerWidth / window.innerHeight < 0.66 ? 'intro_tall' : 'intro_wide');

export default function Film({ videoRef, onBlocked }) {
  const [file] = useState(pick);
  useEffect(() => {
    // Low Power Mode on iPhone can refuse to autoplay
    videoRef.current?.play()?.catch((e) => { if (e.name === 'NotAllowedError') onBlocked?.(); });
  }, [videoRef, onBlocked]);
  return (
    <video ref={videoRef} className="film" src={`${file}.mp4`} poster={`${file}.webp`} onError={onBlocked}
      muted playsInline preload="auto" disablePictureInPicture aria-label="A FrostGuard truck drives at night, then the live map opens" />
  );
}
