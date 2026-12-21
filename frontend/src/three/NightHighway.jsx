import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { roadTexture } from './textures.js';

// Night highway for the intro: the truck stays put and the world streams past it.
const SPEED = 16;          // m/s, about 58 km/h
const LAMP_GAP = 26;       // metres between street lamps
const LAMPS = 8;
const SPAN = LAMP_GAP * LAMPS;

// A spot light whose target lives next to it in the scene, so moving the parent moves both.
function Spot({ target, ...props }) {
  const t = useMemo(() => new THREE.Object3D(), []);
  t.position.set(...target);
  return <><spotLight target={t} {...props} /><primitive object={t} /></>;
}

function MovingRoad() {
  const tex = useMemo(() => {
    const t = roadTexture(); t.repeat.set(300 / 8, 1); t.anisotropy = 16; t.colorSpace = THREE.SRGBColorSpace; return t;
  }, []);
  useFrame((_, dt) => { tex.offset.x = (tex.offset.x + (SPEED * Math.min(dt, 0.05)) / 8) % 1; });
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 2.4]} receiveShadow>
        <planeGeometry args={[300, 12]} />
        <meshStandardMaterial map={tex} bumpMap={tex} bumpScale={1.2} roughness={0.55} metalness={0.05} color="#9aa0a8" />
      </mesh>
      {[-1, 1].map((k) => (
        <mesh key={k} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 2.4 + k * 14]} receiveShadow>
          <planeGeometry args={[300, 16]} />
          <meshStandardMaterial color="#1a1d1a" roughness={1} />
        </mesh>
      ))}
    </group>
  );
}

// Street lamps on both sides; each one wraps back to the front once it has passed the camera.
function Lamps() {
  const refs = useRef([]);
  const items = useMemo(() => Array.from({ length: LAMPS }, (_, i) => ({ x0: -SPAN / 2 + i * LAMP_GAP, side: i % 2 ? 1 : -1 })), []);
  const pole = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2b3036', roughness: 0.5, metalness: 0.7 }), []);
  const head = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffd9a0', emissive: '#ffb547', emissiveIntensity: 6, toneMapped: false }), []);
  const off = useRef(0);
  useFrame((_, dt) => {
    off.current = (off.current + SPEED * Math.min(dt, 0.05)) % SPAN;
    items.forEach((it, i) => {
      let x = it.x0 - off.current;
      if (x < -SPAN / 2) x += SPAN;
      if (refs.current[i]) refs.current[i].position.x = x;
    });
  });
  return items.map((it, i) => {
    const z = it.side < 0 ? -4.6 : 9.4;
    const arm = it.side < 0 ? 1 : -1;
    return (
      <group key={i} ref={(el) => { refs.current[i] = el; }} position={[it.x0, 0, z]}>
        <mesh material={pole} position={[0, 4.5, 0]} castShadow><cylinderGeometry args={[0.09, 0.13, 9, 12]} /></mesh>
        <mesh material={pole} position={[0, 8.95, arm * 1.1]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.06, 0.06, 2.2, 8]} /></mesh>
        <mesh material={head} position={[0, 8.85, arm * 2.1]}><boxGeometry args={[0.7, 0.12, 0.32]} /></mesh>
        {i % 2 === 0 && (
          <Spot position={[0, 8.7, arm * 2.1]} angle={0.95} penumbra={0.8} intensity={140} distance={22} decay={1.6} color="#ffb862" target={[0, 0, arm * 3]} />
        )}
      </group>
    );
  });
}

// Lane reflectors (cat's eyes) that catch the headlights.
function Reflectors() {
  const ref = useRef();
  const count = 60, gap = 5;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const off = useRef(0);
  useFrame((_, dt) => {
    off.current = (off.current + SPEED * Math.min(dt, 0.05)) % gap;
    for (let i = 0; i < count; i++) {
      dummy.position.set(-count * gap / 2 + i * gap - off.current, 0.02, 3.4 - 0.6);
      dummy.updateMatrix(); ref.current.setMatrixAt(i, dummy.matrix);
    }
    ref.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <boxGeometry args={[0.12, 0.03, 0.08]} />
      <meshStandardMaterial color="#fff2c4" emissive="#ffd36b" emissiveIntensity={2.5} toneMapped={false} />
    </instancedMesh>
  );
}

// Far-off city glow and silhouettes so the horizon isn't empty.
function Skyline() {
  const blocks = useMemo(() => {
    let a = 7; const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    return Array.from({ length: 70 }, () => ({ x: (r() - 0.5) * 260, z: -60 - r() * 40, w: 4 + r() * 10, h: 4 + r() * 26, lit: r() }));
  }, []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#0b1018' }), []);
  return (
    <group>
      {blocks.map((b, i) => (
        <mesh key={i} position={[b.x, b.h / 2, b.z]} material={mat}><boxGeometry args={[b.w, b.h, 4]} /></mesh>
      ))}
      <mesh position={[0, 14, -110]}>
        <planeGeometry args={[400, 40]} />
        <meshBasicMaterial color="#ff9b45" transparent opacity={0.08} depthWrite={false} />
      </mesh>
    </group>
  );
}

// Headlight beams and a soft bob so the truck feels like it's moving.
export function DriveFX({ Lb, children }) {
  const g = useRef();
  const front = Lb / 2 + 0.25 + 2.05;
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (g.current) { g.current.position.y = Math.sin(t * 9.1) * 0.006 + Math.sin(t * 2.3) * 0.004; g.current.rotation.x = Math.sin(t * 3.7) * 0.002; }
  });
  return (
    <group ref={g}>
      {children}
      {[-0.8, 0.8].map((z) => (
        <Spot key={z} position={[front, 1.62, z]} angle={0.42} penumbra={0.55} intensity={260} distance={60} decay={1.4} color="#fff4dc" castShadow={z > 0}
          shadow-mapSize={[1024, 1024]} target={[front + 30, 0, z * 1.4]} />
      ))}
      {[-1.13, 1.13].map((z) => <pointLight key={z} position={[-Lb / 2 - 0.4, 1.6, z]} intensity={3} distance={4} color="#ff2a2a" />)}
    </group>
  );
}

export default function NightHighway() {
  return (
    <>
      <color attach="background" args={['#05080d']} />
      <fog attach="fog" args={['#070b12', 18, 120]} />
      <hemisphereLight args={['#5b7396', '#0a0c10', 0.35]} />
      <directionalLight position={[-20, 30, -12]} intensity={0.35} color="#9bb6ff" />
      <MovingRoad />
      <Lamps />
      <Reflectors />
      <Skyline />
    </>
  );
}
