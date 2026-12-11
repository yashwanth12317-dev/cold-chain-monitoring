import { useEffect } from 'react';
import TruckScene from '../three/Scene.jsx';

// Studio render of one truck on a transparent background (used to make the fleet card images).
const HIDE = { current: 0 };
export default function Snap() {
  const q = new URLSearchParams(location.search);
  const vid = q.get('v') || 'TN-38-CB-4721';
  const color = q.get('c') ? `#${q.get('c')}` : undefined;
  useEffect(() => { document.documentElement.style.background = 'transparent'; document.body.style.background = 'transparent'; }, []);
  const entry = { temp_rear: -19, temp_mid: -19.5, temp_front: -20, route_color: color };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'transparent' }}>
      <TruckScene vid={vid} entry={entry} interactive={false} bare studio still={[0.5, 1.6, 0]} camera={[8.6, 2.6, 9.4]} fov={30} tagVis={HIDE} />
    </div>
  );
}
