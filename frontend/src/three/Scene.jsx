import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, ContactShadows, OrbitControls } from '@react-three/drei';
import { EffectComposer, N8AO, Bloom, Vignette, Noise, SMAA, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { roadTexture } from './textures.js';
import * as THREE from 'three';
import ReeferTruck, { palletBoxes } from './ReeferTruck.jsx';
import { makeHeatUniforms } from './heat.js';
import { sensorLayout, statusOf, FLOOR_Y, CEIL_Y, tempAt } from './tempField.js';
import { variantFor } from './variant.js';
import NightHighway, { DriveFX } from './NightHighway.jsx';

const ORBIT_START = [-9.5, 4.6, 8.5];

function Rig({ variant, mode, moveRef, lookRef, controlsRef, autoRotate }) {
  const { camera, gl } = useThree();
  const boxes = useMemo(() => palletBoxes(variant), [variant]);
  const pos = useRef(new THREE.Vector3());
  const prev = useRef('orbit');
  const { Lb } = variant;

  useEffect(() => {
    const el = gl.domElement;
    let drag = null;
    const down = (e) => { if (lookRef.current.enabled) drag = { x: e.clientX, y: e.clientY }; };
    const move = (e) => {
      if (!drag || !lookRef.current.enabled) return;
      lookRef.current.yaw -= (e.clientX - drag.x) * 0.0042;
      lookRef.current.pitch = THREE.MathUtils.clamp(lookRef.current.pitch - (e.clientY - drag.y) * 0.0042, -1.25, 1.25);
      drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => { drag = null; };
    el.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    return () => { el.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [gl, lookRef]);

  useFrame((state, dt) => {
    const inside = mode === 'inside';
    if (inside && prev.current !== 'inside') {
      pos.current.set(-Lb / 2 + 0.9, FLOOR_Y + 1.35, 0);
      lookRef.current.yaw = -Math.PI / 2; lookRef.current.pitch = -0.05;      // face the front wall
    }
    if (!inside && prev.current === 'inside') camera.position.set(...ORBIT_START);
    prev.current = mode;
    if (!inside) {
      const a = state.size.width / state.size.height;
      const f = a < 0.8 ? 66 : a < 1.2 ? 50 : 38;
      if (Math.abs(camera.fov - f) > 0.01) { camera.fov = THREE.MathUtils.damp(camera.fov, f, 6, dt); camera.updateProjectionMatrix(); }
      return;
    }
    const m = moveRef.current, l = lookRef.current, s = 1.9 * Math.min(dt, 0.05);
    const fwd = new THREE.Vector3(-Math.sin(l.yaw), 0, -Math.cos(l.yaw));
    const right = new THREE.Vector3(Math.cos(l.yaw), 0, -Math.sin(l.yaw));
    pos.current.addScaledVector(fwd, m.f * s).addScaledVector(right, m.r * s);
    pos.current.y += m.u * s;
    const p = pos.current;
    p.x = THREE.MathUtils.clamp(p.x, -Lb / 2 + 0.3, Lb / 2 - 0.75);
    p.z = THREE.MathUtils.clamp(p.z, -0.9, 0.9);
    let floor = FLOOR_Y + 0.28;
    for (const b of boxes) if (Math.abs(p.x - b.x) < b.hx + 0.25 && Math.abs(p.z - b.z) < b.hz + 0.25) floor = Math.max(floor, b.top + 0.25);
    p.y = THREE.MathUtils.clamp(p.y, floor, CEIL_Y - 0.14);
    camera.position.copy(p);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(l.pitch, l.yaw, 0);
  });
  return (
    <OrbitControls ref={controlsRef} enabled={mode !== 'inside'} enablePan={false} enableDamping dampingFactor={0.08}
      minDistance={5} maxDistance={20} maxPolarAngle={Math.PI / 2.02} target={[0.6, 1.9, 0]} autoRotate={autoRotate && mode !== 'inside'} autoRotateSpeed={0.9} />
  );
}

function Pin({ point, color }) {
  const ref = useRef();
  useFrame(({ clock }) => { if (ref.current) ref.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 4) * 0.18); });
  if (!point) return null;
  return (
    <group position={point}>
      <mesh><sphereGeometry args={[0.045, 20, 20]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      <mesh ref={ref}><sphereGeometry args={[0.1, 20, 20]} /><meshBasicMaterial color={color} transparent opacity={0.28} toneMapped={false} depthWrite={false} /></mesh>
    </group>
  );
}

function Road() {
  const tex = useMemo(() => { const t = roadTexture(); t.repeat.set(300 / 8, 1); t.anisotropy = 16; return t; }, []);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 2.4]} receiveShadow>
        <planeGeometry args={[300, 12]} />
        <meshStandardMaterial map={tex} bumpMap={tex} bumpScale={1.4} roughness={0.92} metalness={0} />
      </mesh>
      {[-1, 1].map((k) => (
        <mesh key={k} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 2.4 + k * 7.6]} receiveShadow>
          <planeGeometry args={[300, 3.2]} />
          <meshStandardMaterial color="#8a7d68" roughness={1} />
        </mesh>
      ))}
    </group>
  );
}

function Aim({ target }) {
  const { camera } = useThree();
  useEffect(() => { camera.lookAt(...target); }, [camera, target]);
  return null;
}

function IntroRig({ introRef, Lb, doorsRef, tagVis, night = false }) {
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const keys = useMemo(() => night ? [
    // Night drive: headlights toward you, sweep along the side, then rise until the map takes over.
    { t: 0.0, p: [Lb / 2 + 11, 1.0, 5.2], l: [Lb / 2 - 0.5, 1.7, 0], f: 30 },
    { t: 0.3, p: [2.2, 1.5, 9.8], l: [0.6, 1.9, 0], f: 34 },
    { t: 0.55, p: [-Lb / 2 - 7.5, 4.2, 6.5], l: [0.4, 1.6, 0], f: 38 },
    { t: 0.8, p: [-2, 20, 7], l: [0.6, 0, 0.6], f: 40 },
    { t: 1.0, p: [0.6, 52, 0.8], l: [0.6, 0, 0.6], f: 40 },
  ] : [
    { t: 0.0, p: [5, 1.5, 12.5], l: [0.4, 2.0, 0], f: 30 },
    { t: 0.28, p: [-7.5, 2.4, 8.4], l: [0, 2.0, 0], f: 32 },
    { t: 0.5, p: [-Lb / 2 - 5.4, 2.2, 0.8], l: [-Lb / 2, 2.2, 0], f: 40 },
    { t: 0.66, p: [-Lb / 2 - 2.2, 2.3, 0], l: [0, 2.4, 0], f: 48 },
    { t: 0.84, p: [-Lb / 2 + 0.8, 2.55, 0], l: [Lb / 2, 2.5, 0], f: 72 },
    { t: 1.0, p: [Lb / 2 - 1.1, 2.7, 0], l: [Lb / 2 + 1, 2.8, 0], f: 78 },
  ], [Lb, night]);
  const look = useRef(new THREE.Vector3());
  useFrame(({ camera }) => {
    const t = introRef.current;
    let i = 0; while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1], k = sm(a.t, b.t, t);
    camera.position.set(a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k);
    look.current.set(a.l[0] + (b.l[0] - a.l[0]) * k, a.l[1] + (b.l[1] - a.l[1]) * k, a.l[2] + (b.l[2] - a.l[2]) * k);
    camera.lookAt(look.current);
    const f = a.f + (b.f - a.f) * k;
    if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
    doorsRef.current = night ? 0 : sm(0.4, 0.6, t);
    if (tagVis) tagVis.current = sm(0.66, 0.74, t);
  });
  return null;
}

export default function TruckScene({
  vid, entry, mode = 'orbit', doorsOpen = false, heat = false, cutaway = false, picked, onPick, moveRef, interactive = true,
  autoRotate = false, intro = null, cinematic = false, night = false, tagVis = null, still = null, bare = false, studio = false, camera = ORBIT_START, fov = 38, quality = 'high',
}) {
  const variant = useMemo(() => variantFor(vid, entry), [vid, entry?.route_color, entry?.product]);
  const sensors = useMemo(() => sensorLayout(variant.Lb), [variant.Lb]);
  const heatU = useMemo(() => makeHeatUniforms(), []);
  const temps = useMemo(() => ({ rear: Number(entry?.temp_rear), mid: Number(entry?.temp_mid), front: Number(entry?.temp_front) }), [entry?.temp_rear, entry?.temp_mid, entry?.temp_front]);
  const status = useMemo(() => ({ rear: statusOf(temps.rear), mid: statusOf(temps.mid), front: statusOf(temps.front) }), [temps]);
  const doorsRef = useRef(0); const cutRef = useRef({ on: false });
  const lookRef = useRef({ yaw: -Math.PI / 2, pitch: 0, enabled: false });
  const ownMove = useRef({ f: 0, r: 0, u: 0 });
  const mv = moveRef || ownMove;
  const controlsRef = useRef();
  if (!intro) doorsRef.current = doorsOpen || mode === 'inside' ? 1 : 0;
  cutRef.current.on = cutaway;
  lookRef.current.enabled = mode === 'inside';

  useEffect(() => {
    heatU.uHeat.value = heat ? 1 : 0;
    heatU.uX.value.set(sensors[0].pos[0], sensors[1].pos[0], sensors[2].pos[0]);
    heatU.uT.value.set(temps.rear, temps.mid, temps.front);
  }, [heat, temps, sensors, heatU]);

  const pickedColor = picked ? { ok: '#12A36A', warn: '#C98100', crit: '#D92D3F', none: '#8497A8' }[picked.status] : '#12A36A';

  return (
    <Canvas shadows flat={cinematic || night} dpr={[1, quality === 'low' ? 1.25 : 2]} camera={{ position: camera, fov, near: 0.1, far: 80 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!still }}
      onCreated={({ gl }) => { if (cinematic || night) { gl.outputColorSpace = THREE.SRGBColorSpace; return; } gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 0.95; gl.outputColorSpace = THREE.SRGBColorSpace; }}
      style={{ touchAction: 'none' }}>
      {night ? (
        <>
          <NightHighway />
          <Suspense fallback={null}><Environment files="/static/app/hdr/park.hdr" environmentIntensity={0.12} /></Suspense>
          <ContactShadows position={[0.4, 0.01, 0]} scale={16} blur={2.4} opacity={0.6} far={2.5} resolution={1024} frames={1} />
        </>
      ) : cinematic ? (
        <>
          <directionalLight position={[15, 6.5, 11]} color="#fff0dc" intensity={1.35} castShadow shadow-mapSize={[4096, 4096]} shadow-bias={-0.0003} shadow-normalBias={0.05}
            shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={10} shadow-camera-bottom={-10} shadow-camera-near={1} shadow-camera-far={60} />
          <Suspense fallback={null}>
            <Environment files="/static/app/hdr/park.hdr" background backgroundBlurriness={0.03} environmentIntensity={0.55} ground={{ height: 10, radius: 90, scale: 100 }} />
          </Suspense>
          <Road />
          <ContactShadows position={[0.4, 0.01, 0]} scale={16} blur={2.2} opacity={0.35} far={2.5} resolution={1024} frames={1} />
        </>
      ) : (
        <>
      <hemisphereLight args={['#ffffff', '#c9d6df', studio ? 0.2 : 0.5]} />
      <directionalLight position={[-6, 11, 7]} intensity={2.1} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.04}
        shadow-camera-left={-9} shadow-camera-right={9} shadow-camera-top={8} shadow-camera-bottom={-8} shadow-camera-near={1} shadow-camera-far={30} />
      <Suspense fallback={null}>
        {studio ? <Environment files="/static/app/hdr/park.hdr" environmentIntensity={0.5} /> : <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={2.6} position={[0, 8, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[16, 16, 1]} color="#ffffff" />
          <Lightformer form="rect" intensity={1.6} position={[-9, 3, 4]} rotation={[0, Math.PI / 2.4, 0]} scale={[10, 5, 1]} color="#fff6ea" />
          <Lightformer form="rect" intensity={1.2} position={[9, 3, -4]} rotation={[0, -Math.PI / 2.4, 0]} scale={[10, 5, 1]} color="#dcecff" />
          <Lightformer form="rect" intensity={0.8} position={[0, 2, -10]} scale={[16, 4, 1]} color="#ffffff" />
        </Environment>}
      </Suspense>
      {/* ground */}
      <mesh visible={!bare} rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.001, 0]}>
        <circleGeometry args={[40, 64]} />
        <meshStandardMaterial color="#c5d1da" roughness={0.95} />
      </mesh>
      <ContactShadows position={[0.4, 0.003, 0]} scale={18} blur={2.4} opacity={0.5} far={3} resolution={512} frames={1} />

        </>
      )}
      {picked && <Pin point={picked.point} color={pickedColor} />}
      {interactive ? (
        <group onClick={(e) => {
          if (e.delta > 6) return;
          if (!(mode === 'inside' || cutaway)) return;
          const o = e.object; if (!o.userData?.probe) return;
          e.stopPropagation();
          // Ignore back-faces seen from outside the cargo box.
          const p = e.point.toArray();
          if (Math.abs(p[0]) > variant.Lb / 2 + 0.01 || Math.abs(p[2]) > 1.25 || p[1] < FLOOR_Y - 0.1 || p[1] > CEIL_Y + 0.15) return;
          const xs = { rear: sensors[0].pos[0], mid: sensors[1].pos[0], front: sensors[2].pos[0] };
          onPick?.({ point: p, temp: tempAt(p[0], temps, xs) });
        }}>
          <ReeferTruck variant={variant} temps={temps} status={status} sensors={sensors} heatU={heatU} doorsRef={doorsRef} cutRef={cutRef} quality={quality} />
        </group>
      ) : (
        night ? (
          <DriveFX Lb={variant.Lb}>
            <ReeferTruck variant={variant} temps={temps} status={status} sensors={sensors} heatU={heatU} doorsRef={doorsRef} cutRef={cutRef} quality={quality} weathered tagVis={tagVis} />
          </DriveFX>
        ) : <ReeferTruck variant={variant} temps={temps} status={status} sensors={sensors} heatU={heatU} doorsRef={doorsRef} cutRef={cutRef} quality={quality} weathered={cinematic} tagVis={tagVis} />
      )}
      {interactive && <Rig variant={variant} mode={mode} moveRef={mv} lookRef={lookRef} controlsRef={controlsRef} autoRotate={autoRotate} />}
      {intro && <IntroRig introRef={intro} Lb={variant.Lb} doorsRef={doorsRef} tagVis={tagVis} night={night} />}
      {night && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.95} luminanceSmoothing={0.3} />
          <SMAA />
          <Noise opacity={0.03} premultiply />
          <Vignette offset={0.2} darkness={0.7} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
      {cinematic && (
        <EffectComposer multisampling={0}>
          <N8AO aoRadius={0.55} distanceFalloff={0.7} intensity={2.4} quality="medium" />
          <Bloom mipmapBlur intensity={0.35} luminanceThreshold={1.3} luminanceSmoothing={0.25} />
          <SMAA />
          <Noise opacity={0.045} premultiply />
          <Vignette offset={0.25} darkness={0.55} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
      {still && <Aim target={still} />}
      {!interactive && !intro && !still && <OrbitControls enablePan={false} enableZoom={false} autoRotate autoRotateSpeed={1.1} maxPolarAngle={Math.PI / 2.02} minPolarAngle={Math.PI / 3} target={[0.6, 1.9, 0]} />}
    </Canvas>
  );
}
