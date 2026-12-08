import { Suspense, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Float, Html } from '@react-three/drei';

// Procedurally built reefer truck (original geometry, no third-party model).
// Swap for a licensed .glb later with useGLTF if one is supplied.
function Truck({ color = '#4FC3F7', label = 'FROSTGUARD', reduced = false, segments = 20 }) {
  const group = useRef();
  useFrame((state) => {
    if (reduced || !group.current) return;
    group.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.4) * 0.35;
  });
  const body = '#F4F8FB', glass = '#1B2A3A', tyre = '#202A36', hub = '#C9D6DF';
  return (
    <group ref={group} position={[0, -0.3, 0]}>
      <mesh position={[-0.6, 0.45, 0]} castShadow>
        <boxGeometry args={[3.4, 1.9, 1.9]} />
        <meshStandardMaterial color={body} roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh position={[-0.6, -0.42, 0]}>
        <boxGeometry args={[3.42, 0.14, 1.92]} />
        <meshStandardMaterial color={color} roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[2.0, -0.05, 0]} castShadow>
        <boxGeometry args={[1.1, 1.4, 1.8]} />
        <meshStandardMaterial color={color} roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[2.56, 0.25, 0]}>
        <boxGeometry args={[0.06, 0.62, 1.5]} />
        <meshStandardMaterial color={glass} roughness={0.2} metalness={0.4} />
      </mesh>
      <mesh position={[1.2, 1.42, 0]}>
        <boxGeometry args={[0.5, 0.28, 0.5]} />
        <meshStandardMaterial color={body} roughness={0.35} />
      </mesh>
      {[-1.5, 0.6, 2.2].map((x) =>
        [-1.0, 1.0].map((z) => (
          <group key={`${x}-${z}`} position={[x, -1.05, z]} rotation={[Math.PI / 2, 0, 0]}>
            <mesh>
              <cylinderGeometry args={[0.42, 0.42, 0.32, segments]} />
              <meshStandardMaterial color={tyre} roughness={0.8} />
            </mesh>
            <mesh position={[0, 0.18, 0]}>
              <cylinderGeometry args={[0.18, 0.18, 0.02, segments]} />
              <meshStandardMaterial color={hub} roughness={0.3} metalness={0.7} />
            </mesh>
          </group>
        ))
      )}
      <Html position={[-0.6, 2.0, 0]} center distanceFactor={9} zIndexRange={[5, 0]}>
        <span className="truck-tag mono">{label}</span>
      </Html>
    </group>
  );
}

export default function Truck3D({ interactive = true, label, color, height = 360 }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobile = typeof window !== 'undefined' && window.innerWidth < 720;
  const segments = useMemo(() => (mobile ? 10 : 22), [mobile]);
  return (
    <div className="truck-canvas" style={{ height }} role="img" aria-label="Interactive 3D model of a refrigerated truck">
      <Canvas
        dpr={[1, mobile ? 1.25 : 1.75]}
        camera={{ position: [0, 1.4, 9.5], fov: 30 }}
        frameloop={reduced ? 'demand' : 'always'}
      >
        <ambientLight intensity={0.9} />
        <directionalLight position={[4, 7, 6]} intensity={1.1} />
        <directionalLight position={[-6, 3, -4]} intensity={0.5} color="#9FE9FF" />
        <Suspense fallback={null}>
          <Float speed={reduced ? 0 : 1.2} rotationIntensity={0} floatIntensity={reduced ? 0 : 0.4}>
            <Truck color={color} label={label} reduced={reduced} segments={segments} />
          </Float>
        </Suspense>
        {interactive && (
          <OrbitControls enablePan={false} enableDamping dampingFactor={0.08} minDistance={6} maxDistance={14}
            minPolarAngle={0.9} maxPolarAngle={1.9} autoRotate={!reduced} autoRotateSpeed={0.6} />
        )}
      </Canvas>
    </div>
  );
}
