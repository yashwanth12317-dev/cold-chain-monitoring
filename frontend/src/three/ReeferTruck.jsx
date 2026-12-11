import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Html } from '@react-three/drei';
import { applyHeat } from './heat.js';
import { sideTexture, plateTexture, chevronTexture, panelTexture, floorTextures, cartonTexture, perforatedTexture } from './textures.js';
import { STATUS_HEX, FLOOR_Y } from './tempField.js';

// Real-world scale: 1 unit = 1 metre. x runs rear (-) to front (+), y is up, z is across the truck.
const TYRE_PROFILE = [[0.30, -0.15], [0.36, -0.155], [0.46, -0.16], [0.52, -0.14], [0.535, -0.1], [0.54, -0.05], [0.54, 0.05], [0.535, 0.1], [0.52, 0.14], [0.46, 0.16], [0.36, 0.155], [0.30, 0.15]];

export const palletBoxes = (variant) =>
  variant.pallets.map((p) => ({ x: p.x, z: p.z, hx: 0.6, hz: 0.4, top: FLOOR_Y + 0.15 + p.layers * 0.24 }));

function Mesh({ s, p = [0, 0, 0], r, m, probe = false, cast = true, receive = true, geo }) {
  return (
    <mesh position={p} rotation={r} castShadow={cast} receiveShadow={receive} userData={{ probe, truck: true }} material={m}>
      {geo || <boxGeometry args={s} />}
    </mesh>
  );
}

function Wheel({ x, z, mats, tyreGeo }) {
  const out = Math.sign(z) || 1;
  return (
    <group position={[x, 0.52, z]}>
      <mesh geometry={tyreGeo} rotation={[Math.PI / 2, 0, 0]} castShadow material={mats.rubber} userData={{ truck: true }} />
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, out * 0.03]} material={mats.alu} userData={{ truck: true }}>
        <cylinderGeometry args={[0.31, 0.31, 0.26, 28]} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, out * 0.165]} material={mats.black} userData={{ truck: true }}>
        <cylinderGeometry args={[0.2, 0.2, 0.02, 24]} />
      </mesh>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.14, Math.sin(a) * 0.14, out * 0.17]} rotation={[Math.PI / 2, 0, 0]} material={mats.chrome} userData={{ truck: true }}>
            <cylinderGeometry args={[0.022, 0.022, 0.025, 8]} />
          </mesh>
        );
      })}
    </group>
  );
}

function Sensor({ s, temp, status, tagVis }) {
  const tagRef = useRef();
  useFrame(() => { if (tagVis && tagRef.current) tagRef.current.style.opacity = String(tagVis.current); });
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...s.normal)), [s]);
  const n = s.normal;
  const col = STATUS_HEX[status];
  return (
    <group position={s.pos}>
      <mesh quaternion={q}>
        <cylinderGeometry args={[0.07, 0.07, 0.04, 24]} />
        <meshStandardMaterial color="#e8eef2" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[n[0] * 0.035, n[1] * 0.035, n[2] * 0.035]}>
        <sphereGeometry args={[0.022, 16, 16]} />
        <meshBasicMaterial color={col} toneMapped={false} />
      </mesh>
      <mesh position={[n[0] * 0.03, n[1] * 0.03, n[2] * 0.03]} quaternion={q}>
        <ringGeometry args={[0.1, 0.115, 32]} />
        <meshBasicMaterial color={col} transparent opacity={0.55} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <Html position={[n[0] * 0.28, n[1] * 0.28, n[2] * 0.28]} center distanceFactor={4.2} zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={tagRef} className="sensor-tag" style={{ borderColor: col }}>
          <b>{s.code}</b> {s.label}
          <span style={{ color: col }}>{temp == null ? '—' : `${temp.toFixed(1)}°C`}</span>
        </div>
      </Html>
    </group>
  );
}

function Pallet({ pl, variant, mats }) {
  const h = pl.layers * 0.24;
  const tex = useMemo(() => {
    const t = cartonTexture(pl.kind, variant.accent).clone();
    t.needsUpdate = true; t.repeat.set(3, pl.layers); return t;
  }, [pl, variant.accent]);
  const side = useMemo(() => {
    const t = cartonTexture(pl.kind, variant.accent).clone();
    t.needsUpdate = true; t.repeat.set(2, pl.layers); return t;
  }, [pl, variant.accent]);
  const loadMats = useMemo(() => {
    const a = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, envMapIntensity: 0.35 });
    const b = new THREE.MeshStandardMaterial({ map: side, roughness: 0.75, envMapIntensity: 0.35 });
    const top = new THREE.MeshStandardMaterial({ color: '#dfe5ea', roughness: 0.8, envMapIntensity: 0.35 });
    return [a, a, top, top, b, b];
  }, [tex, side]);
  return (
    <group position={[pl.x, FLOOR_Y, pl.z]} rotation={[0, pl.turn, 0]}>
      <Mesh s={[1.2, 0.03, 0.8]} p={[0, 0.13, 0]} m={mats.wood} probe />
      {[-0.34, 0, 0.34].map((z) => <Mesh key={z} s={[1.2, 0.09, 0.09]} p={[0, 0.045, z]} m={mats.wood} />)}
      <Mesh s={[1.12, h, 0.76]} p={[0, 0.145 + h / 2, 0]} m={loadMats} probe />
      <mesh position={[0, 0.145 + h / 2, 0]} userData={{ truck: true }} material={mats.wrap} raycast={() => null}>
        <boxGeometry args={[1.14, h + 0.02, 0.78]} />
      </mesh>
    </group>
  );
}

export default function ReeferTruck({ variant, temps, status, sensors, heatU, doorsRef, cutRef, quality = 'high', weathered = false, tagVis = null }) {
  const LS = weathered ? 0.4 : 1;
  const { Lb, innerLen, accent, cab: cabColor, vid } = variant;
  const x0 = Lb / 2 + 0.25;                                 // back of the cab
  const rearAxle = -Lb / 2 + 1.15, frontAxle = x0 + 0.95;

  const M = useMemo(() => {
    const floor = floorTextures();
    floor.bump.repeat.set(1, 2.4); floor.color.repeat.set(1, 2.4);
    const panel = panelTexture(innerLen, 2.35);
    const heat = (opts) => applyHeat(new THREE.MeshStandardMaterial({ envMapIntensity: 0.3, ...opts }), heatU);
    const frp = new THREE.MeshPhysicalMaterial({ color: '#f4f7f9', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 });
    const livery = (frontOnRight) => new THREE.MeshPhysicalMaterial({
      map: sideTexture({ vid, accent, Lb, frontOnRight, weathered }), roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.35,
    });
    const chev = chevronTexture(); chev.repeat.set(4, 1);
    return {
      frp,
      liveryR: livery(true), liveryL: livery(false),
      inner: heat({ map: panel, roughness: 0.55 }),
      innerCeil: heat({ map: panel, roughness: 0.5 }),
      floor: heat({ map: floor.color, bumpMap: floor.bump, bumpScale: 1.2, roughness: 0.38, metalness: 0.55 }),
      alu: new THREE.MeshStandardMaterial({ color: '#c9d2d9', roughness: 0.32, metalness: 0.9 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#eef3f6', roughness: 0.12, metalness: 1 }),
      rubber: new THREE.MeshStandardMaterial({ color: '#14181c', roughness: 0.92 }),
      black: new THREE.MeshStandardMaterial({ color: '#101418', roughness: 0.55, metalness: 0.35 }),
      dark: new THREE.MeshStandardMaterial({ color: '#2a3138', roughness: 0.7, metalness: 0.4 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#0b1a26', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.9, envMapIntensity: 1.8, side: THREE.DoubleSide }),
      cabPaint: new THREE.MeshPhysicalMaterial({ color: cabColor, roughness: 0.28, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }),
      accent: new THREE.MeshPhysicalMaterial({ color: accent, roughness: 0.35, metalness: 0.2, clearcoat: 0.8 }),
      lamp: new THREE.MeshStandardMaterial({ color: '#fff7e0', emissive: '#fff2c0', emissiveIntensity: 0.9, roughness: 0.2 }),
      amber: new THREE.MeshStandardMaterial({ color: '#ffb000', emissive: '#ff9a00', emissiveIntensity: 0.9 }),
      red: new THREE.MeshStandardMaterial({ color: '#b01020', emissive: '#d01828', emissiveIntensity: 0.6 }),
      led: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      wood: new THREE.MeshStandardMaterial({ color: '#b4864f', roughness: 0.85, envMapIntensity: 0.3 }),
      wrap: new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.13, roughness: 0.15, clearcoat: 1, depthWrite: false }),
      perf: new THREE.MeshStandardMaterial({ map: (() => { const t = perforatedTexture(); t.repeat.set(Math.max(1, Lb * 0.62 / 0.9), 1); return t; })(), roughness: 0.6, envMapIntensity: 0.3 }),
      chevron: new THREE.MeshStandardMaterial({ map: chev, roughness: 0.5 }),
      plate: new THREE.MeshStandardMaterial({ map: plateTexture(vid), roughness: 0.5 }),
      evap: new THREE.MeshStandardMaterial({ color: '#eaf0f4', roughness: 0.45, envMapIntensity: 0.4 }),
    };
  }, [vid, accent, cabColor, Lb, innerLen, heatU, weathered]);

  const tyreGeo = useMemo(() => new THREE.LatheGeometry(TYRE_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), quality === 'low' ? 24 : 44), [quality]);
  const cabGeo = useMemo(() => {
    const pts = [[0, 1.15], [0, 2.95], [0.1, 3.08], [1.15, 3.08], [1.55, 2.35], [1.95, 2.2], [1.98, 0.75], [1.55, 0.75], [1.55, 1.15]];
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1.9, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.05, bevelSegments: 4, curveSegments: 6 });
    g.translate(0, 0, -0.95);
    return g;
  }, []);
  const sideGlass = useMemo(() => new THREE.ShapeGeometry(new THREE.Shape([[0.2, 2.92], [1.08, 2.92], [1.42, 2.4], [0.2, 2.4]].map(([x, y]) => new THREE.Vector2(x, y)))), []);
  const windshield = useMemo(() => {
    const a = new THREE.Vector2(1.15, 3.0), b = new THREE.Vector2(1.56, 2.38);
    const d = b.clone().sub(a); const len = d.length();
    const n = new THREE.Vector2(-d.y, d.x).normalize(); if (n.x < 0) n.negate();
    return { pos: [(a.x + b.x) / 2 + n.x * 0.075, (a.y + b.y) / 2 + n.y * 0.075, 0], rot: Math.atan2(d.y, d.x), len };
  }, []);

  const roofRef = useRef(); const nearL = useRef(); const nearR = useRef();
  const doorL = useRef(); const doorR = useRef(); const angle = useRef(0);
  useFrame((state, dt) => {
    const target = doorsRef.current;                                       // 0 closed … 1 open
    angle.current = THREE.MathUtils.damp(angle.current, target, 3.2, dt);
    const a = angle.current * 1.85;
    if (doorR.current) doorR.current.rotation.y = a;
    if (doorL.current) doorL.current.rotation.y = -a;
    const cut = cutRef.current.on;
    if (roofRef.current) roofRef.current.visible = !cut;
    const camSide = state.camera.position.z >= 0 ? 1 : -1;
    if (nearR.current) nearR.current.visible = !(cut && camSide > 0);
    if (nearL.current) nearL.current.visible = !(cut && camSide < 0);
  });

  const frontEnd = x0 + 1.98;
  const chassisA = -Lb / 2 + 0.15, chassisB = frontEnd - 0.2;
  const ceilLedLen = Math.max(1, Lb - 2.2);

  return (
    <group>
      {/* ------------------------------------------------ chassis & running gear */}
      {[-0.55, 0.55].map((z) => <Mesh key={z} s={[chassisB - chassisA, 0.2, 0.09]} p={[(chassisA + chassisB) / 2, 0.93, z]} m={M.black} />)}
      {[-Lb / 2 + 0.7, -0.6, 0.9, Lb / 2 - 0.4].map((x) => <Mesh key={x} s={[0.09, 0.1, 1.2]} p={[x, 1.0, 0]} m={M.black} />)}
      <Mesh s={[chassisB - chassisA - 0.6, 0.08, 0.08]} p={[(chassisA + chassisB) / 2, 0.7, 0]} m={M.dark} geo={<cylinderGeometry args={[0.05, 0.05, chassisB - chassisA - 0.6, 12]} />} r={[0, 0, Math.PI / 2]} />
      {[[rearAxle, 1.9], [frontAxle, 1.7]].map(([x, w]) => (
        <Mesh key={x} s={[0, 0, 0]} p={[x, 0.52, 0]} m={M.dark} geo={<cylinderGeometry args={[0.075, 0.075, w, 14]} />} r={[Math.PI / 2, 0, 0]} />
      ))}
      <Mesh s={[0, 0, 0]} p={[Lb / 2 - 0.55, 0.78, 0.82]} m={M.alu} geo={<cylinderGeometry args={[0.28, 0.28, 0.95, 20]} />} r={[0, 0, Math.PI / 2]} />
      <Mesh s={[0.5, 0.3, 0.35]} p={[-0.8, 0.8, -0.78]} m={M.dark} />
      {[1.02, 0.68, -0.68, -1.02].map((z) => <Wheel key={z} x={rearAxle} z={z} mats={M} tyreGeo={tyreGeo} />)}
      {[0.97, -0.97].map((z) => <Wheel key={z} x={frontAxle} z={z} mats={M} tyreGeo={tyreGeo} />)}
      {[1, -1].map((s) => <Mesh key={s} s={[0.03, 0.4, 0.6]} p={[rearAxle - 0.75, 0.62, s * 0.88]} m={M.rubber} />)}

      {/* ------------------------------------------------ insulated cargo box */}
      <Mesh s={[Lb, 0.15, 2.4]} p={[0, 1.175, 0]} probe
        m={[M.frp, M.frp, M.floor, M.dark, M.frp, M.frp]} />
      <group ref={roofRef}>
        <Mesh s={[Lb, 0.1, 2.4]} p={[0, 3.65, 0]} probe m={[M.frp, M.frp, M.frp, M.innerCeil, M.frp, M.frp]} />
        <Mesh s={[Lb, 0.05, 0.05]} p={[0, 3.72, 1.19]} m={M.alu} />
        <Mesh s={[Lb, 0.05, 0.05]} p={[0, 3.72, -1.19]} m={M.alu} />
      </group>
      <group ref={nearR}>
        <Mesh s={[Lb, 2.35, 0.1]} p={[0, 2.425, 1.15]} probe m={[M.frp, M.frp, M.frp, M.frp, M.liveryR, M.inner]} />
      </group>
      <group ref={nearL}>
        <Mesh s={[Lb, 2.35, 0.1]} p={[0, 2.425, -1.15]} probe m={[M.frp, M.frp, M.frp, M.frp, M.inner, M.liveryL]} />
      </group>
      <Mesh s={[0.12, 2.35, 2.2]} p={[Lb / 2 - 0.06, 2.425, 0]} probe m={[M.frp, M.inner, M.frp, M.frp, M.frp, M.frp]} />

      {/* aluminium trims, rub rails, marker lights */}
      {[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([sx, sz]) => <Mesh key={`${sx}${sz}`} s={[0.09, 2.5, 0.09]} p={[sx * (Lb / 2 - 0.01), 2.4, sz * 1.195]} m={M.alu} />)}
      {[-1, 1].map((sz) => (
        <group key={sz}>
          <Mesh s={[Lb, 0.09, 0.07]} p={[0, 1.1, sz * 1.2]} m={M.alu} />
          <Mesh s={[Lb - 0.2, 0.045, 0.035]} p={[0, 1.78, sz * 1.215]} m={M.alu} />
          {Array.from({ length: Math.floor(Lb / 1.3) }, (_, i) => (
            <Mesh key={i} s={[0.14, 0.05, 0.025]} p={[-Lb / 2 + 0.6 + i * 1.3, 3.58, sz * 1.215]} m={M.amber} cast={false} />
          ))}
        </group>
      ))}

      {/* ------------------------------------------------ rear doors (swing open) */}
      <group ref={doorR} position={[-Lb / 2, 2.425, 1.1]}>
        <Mesh s={[0.1, 2.35, 1.1]} p={[0.05, 0, -0.55]} probe m={[M.inner, M.frp, M.frp, M.frp, M.frp, M.frp]} />
        {[-0.2, 0.2].map((z) => <Mesh key={z} s={[0.035, 2.2, 0.035]} p={[-0.02, 0, -0.55 + z]} m={M.chrome} geo={<cylinderGeometry args={[0.018, 0.018, 2.2, 10]} />} />)}
        <Mesh s={[0.05, 0.05, 0.14]} p={[-0.05, -0.1, -0.35]} m={M.chrome} />
        {[-0.9, 0.9].map((y) => <Mesh key={y} s={[0.06, 0.2, 0.08]} p={[0.0, y, -0.03]} m={M.black} />)}
      </group>
      <group ref={doorL} position={[-Lb / 2, 2.425, -1.1]}>
        <Mesh s={[0.1, 2.35, 1.1]} p={[0.05, 0, 0.55]} probe m={[M.inner, M.frp, M.frp, M.frp, M.frp, M.frp]} />
        {[-0.2, 0.2].map((z) => <Mesh key={z} s={[0.035, 2.2, 0.035]} p={[-0.02, 0, 0.55 + z]} m={M.chrome} geo={<cylinderGeometry args={[0.018, 0.018, 2.2, 10]} />} />)}
        <Mesh s={[0.05, 0.05, 0.14]} p={[-0.05, -0.1, 0.35]} m={M.chrome} />
        {[-0.9, 0.9].map((y) => <Mesh key={y} s={[0.06, 0.2, 0.08]} p={[0.0, y, 0.03]} m={M.black} />)}
      </group>
      {/* door gasket and sill */}
      {[-1.085, 1.085].map((z) => <Mesh key={z} s={[0.04, 2.35, 0.03]} p={[-Lb / 2 + 0.12, 2.425, z]} m={M.rubber} />)}
      <Mesh s={[0.04, 0.03, 2.2]} p={[-Lb / 2 + 0.12, 3.585, 0]} m={M.rubber} />
      {/* rear plate, conspicuity tape, lights, underrun bar */}
      <Mesh s={[0.01, 0.25, 0.5]} p={[-Lb / 2 - 0.012, 1.62, 0]} m={M.plate} cast={false} />
      <Mesh s={[0.01, 0.12, 2.1]} p={[-Lb / 2 - 0.012, 1.4, 0]} m={M.chevron} cast={false} />
      {[-1.13, 1.13].map((z) => <Mesh key={z} s={[0.07, 0.34, 0.13]} p={[-Lb / 2 - 0.03, 1.6, z]} m={M.red} cast={false} />)}
      <Mesh s={[0.08, 0.12, 2.1]} p={[-Lb / 2 - 0.22, 0.65, 0]} m={M.alu} />
      {[-0.9, 0.9].map((z) => <Mesh key={z} s={[0.2, 0.06, 0.06]} p={[-Lb / 2 - 0.12, 0.65, z]} m={M.dark} />)}

      {/* ------------------------------------------------ refrigeration unit on the front wall */}
      <group position={[Lb / 2 + 0.19, 3.4, 0]}>
        <Mesh s={[0.38, 0.56, 1.45]} p={[0, 0, 0]} m={M.evap} />
        <Mesh s={[0.04, 0.34, 1.1]} p={[0.2, -0.02, 0]} m={M.black} />
        {[-0.12, -0.04, 0.04, 0.12].map((y) => <Mesh key={y} s={[0.05, 0.012, 1.1]} p={[0.205, y, 0]} m={M.alu} />)}
        <Mesh s={[0.3, 0.025, 1.3]} p={[0, 0.292, 0]} m={M.accent} />
      </group>

      {/* ------------------------------------------------ cab */}
      <group position={[x0, 0, 0]}>
        <mesh geometry={cabGeo} castShadow receiveShadow material={M.cabPaint} userData={{ truck: true }} />
        {/* windshield + side glass */}
        <mesh position={windshield.pos} rotation={[0, 0, windshield.rot]} userData={{ truck: true }} material={M.glass}>
          <boxGeometry args={[windshield.len - 0.02, 0.012, 1.8]} />
        </mesh>
        {[1, -1].map((sg) => (
          <group key={sg}>
            <mesh geometry={sideGlass} position={[0, 0, sg * 1.056]} scale={[1, 1, sg]} material={M.glass} userData={{ truck: true }} />
            <Mesh s={[0.012, 1.7, 0.01]} p={[0.17, 2.05, sg * 1.06]} m={M.black} cast={false} />
            <Mesh s={[0.012, 1.7, 0.01]} p={[1.2, 2.0, sg * 1.06]} m={M.black} cast={false} />
            <Mesh s={[1.05, 0.012, 0.01]} p={[0.69, 1.2, sg * 1.06]} m={M.black} cast={false} />
            <Mesh s={[0.16, 0.035, 0.03]} p={[1.02, 2.1, sg * 1.065]} m={M.chrome} cast={false} />
            <Mesh s={[0.55, 0.05, 0.2]} p={[0.62, 0.72, sg * 1.0]} m={M.dark} />
            {/* mirror */}
            <Mesh s={[0.04, 0.04, 0.26]} p={[1.0, 2.55, sg * 1.13]} m={M.black} />
            <Mesh s={[0.1, 0.34, 0.1]} p={[1.0, 2.55, sg * 1.26]} m={M.black} />
            {/* head and indicator lamps, fog lamp */}
            <Mesh s={[0.05, 0.2, 0.4]} p={[1.99, 2.0, sg * 0.78]} m={M.lamp} cast={false} />
            <Mesh s={[0.05, 0.08, 0.2]} p={[1.99, 1.72, sg * 0.82]} m={M.amber} cast={false} />
            <Mesh s={[0.05, 0.1, 0.14]} p={[2.0, 1.0, sg * 0.82]} m={M.lamp} cast={false} />
          </group>
        ))}
        {/* grille, bumper, front plate */}
        <Mesh s={[0.03, 0.56, 1.1]} p={[1.99, 1.62, 0]} m={M.black} />
        {[1.4, 1.52, 1.64, 1.76, 1.88].map((y) => <Mesh key={y} s={[0.04, 0.018, 1.06]} p={[2.005, y, 0]} m={M.chrome} cast={false} />)}
        <Mesh s={[0.2, 0.3, 2.1]} p={[1.95, 0.88, 0]} m={M.dark} />
        <Mesh s={[0.01, 0.2, 0.5]} p={[2.056, 0.9, 0]} m={M.plate} cast={false} />
        <Mesh s={[0.04, 0.05, 0.5]} p={[1.99, 2.14, 0]} m={M.accent} cast={false} />
        {/* roof lamps and visor */}
        {[-0.5, 0, 0.5].map((z) => <Mesh key={z} s={[0.1, 0.05, 0.12]} p={[1.05, 3.12, z]} m={M.amber} cast={false} />)}
        <Mesh s={[0.3, 0.04, 1.95]} p={[1.28, 3.0, 0]} m={M.black} r={[0, 0, -0.5]} />
        {/* wipers */}
        {[-0.45, 0.35].map((z) => <Mesh key={z} s={[0.012, 0.012, 0.55]} p={[1.42, 2.55, z]} m={M.black} r={[0.0, 0, -0.5]} cast={false} />)}
      </group>
      {/* cab-to-box gap fairing */}
      <Mesh s={[0.3, 0.12, 2.0]} p={[Lb / 2 + 0.12, 1.12, 0]} m={M.dark} />

      {/* ------------------------------------------------ interior */}
      <Mesh s={[innerLen, 0.12, 0.05]} p={[-0.02, FLOOR_Y + 0.06, 1.075]} m={M.alu} probe />
      <Mesh s={[innerLen, 0.12, 0.05]} p={[-0.02, FLOOR_Y + 0.06, -1.075]} m={M.alu} probe />
      {/* evaporator on the front wall */}
      <group position={[Lb / 2 - 0.12 - 0.15, 3.15, 0]}>
        <Mesh s={[0.3, 0.8, 1.6]} p={[0, 0, 0]} probe m={M.evap} />
        {[-0.4, 0.4].map((z) => (
          <group key={z} position={[-0.155, 0, z]}>
            <mesh rotation={[0, -Math.PI / 2, 0]} userData={{ truck: true }} material={M.black}><circleGeometry args={[0.3, 32]} /></mesh>
            <mesh rotation={[0, -Math.PI / 2, 0]} position={[-0.004, 0, 0]} userData={{ truck: true }} material={M.chrome}><ringGeometry args={[0.285, 0.31, 32]} /></mesh>
            {[0, 1, 2, 3, 4].map((i) => <Mesh key={i} s={[0.008, 0.52, 0.04]} p={[-0.008, 0, 0]} m={M.alu} r={[(i * Math.PI) / 5, 0, 0]} cast={false} />)}
            <Mesh s={[0.02, 0.07, 0.07]} p={[-0.015, 0, 0]} m={M.chrome} cast={false} />
          </group>
        ))}
        <Mesh s={[0.31, 0.02, 1.62]} p={[0, -0.41, 0]} m={M.alu} />
      </group>
      {/* air chute along the ceiling */}
      <Mesh s={[Lb * 0.62, 0.1, 0.7]} p={[Lb / 2 - 0.12 - 0.3 - (Lb * 0.62) / 2, 3.545, 0]} m={[M.evap, M.evap, M.evap, M.perf, M.evap, M.evap]} probe />
      {/* LED light strips */}
      {[-0.82, 0.82].map((z) => <Mesh key={z} s={[ceilLedLen, 0.012, 0.09]} p={[-0.25, 3.592, z]} m={M.led} cast={false} receive={false} />)}
      <pointLight position={[-Lb * 0.26, 3.35, 0]} intensity={5 * LS} distance={7} decay={1.7} color="#f4f8ff" />
      <pointLight position={[0.1, 3.35, 0]} intensity={5 * LS} distance={7} decay={1.7} color="#f4f8ff" />
      <pointLight position={[Lb * 0.26, 3.35, 0]} intensity={5 * LS} distance={7} decay={1.7} color="#f4f8ff" />

      {variant.pallets.map((pl, i) => <Pallet key={i} pl={pl} variant={variant} mats={M} />)}

      {sensors.map((s) => <Sensor key={s.key} s={s} temp={temps[s.key]} status={status[s.key]} tagVis={tagVis} />)}
    </group>
  );
}
