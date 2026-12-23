import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Html, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import ReeferTruck from '../three/ReeferTruck.jsx';
import { makeHeatUniforms } from '../three/heat.js';
import { sensorLayout } from '../three/tempField.js';
import { limitsOf, zoneLevel } from '../lib/fleet.js';
import { hashStr, rng, variantFor } from '../three/variant.js';
import { LEVEL_HEX, deg } from './data.js';

// Cutaway of one warehouse, 1 unit = 1 metre. Cold rooms stand side by side at the back (z < 0),
// the loading dock runs along the front (z > 0) and the next incoming truck is backed up to it.
const DEPTH = 9, DOCK = 5.5, WALL = 4.4, CUT = 1.1, T = 0.18;
const PALLET = 1.35, SHELF = 1.4;
const FLOOR = { blast: '#8fbbdc', frozen: '#b4cfe0', chiller: '#c3d6bd', dock: '#a9a7a0' };
const TINT = { warn: '#f5ad4e', crit: '#ee7468' };
const CARGO = { blast: ['#f3f6f8', '#dfe8ee'], frozen: ['#f1ede2', '#d9b98a', '#c9a271'], chiller: ['#2f6fb5', '#3f83cb', '#e9edf0'], dock: ['#d9b98a', '#c9a271'] };

export function layoutRooms(rooms) {
  const stores = rooms.filter((r) => r.kind !== 'dock');
  const W = 6 + stores.length * 5.5;
  const weight = stores.map((r) => Math.sqrt(r.pallets_capacity) + 4);
  const total = weight.reduce((a, b) => a + b, 0);
  let x = -W / 2;
  const placed = stores.map((room, i) => {
    const w = (weight[i] / total) * W;
    x += w;
    return { room, cx: x - w / 2, w, cz: -DEPTH / 2, d: DEPTH };
  });
  const dock = rooms.find((r) => r.kind === 'dock');
  if (dock) placed.push({ room: dock, cx: 0, w: W, cz: DOCK / 2, d: DOCK });
  return { W, placed };
}

function Box({ s, p, color, r = 0.6, m = 0, ...rest }) {
  return <mesh position={p} castShadow receiveShadow {...rest}><boxGeometry args={s} /><meshStandardMaterial color={color} roughness={r} metalness={m} /></mesh>;
}

// Many equal boxes in one draw call. items: { p: [x, y, z], color }
function Boxes({ size, items, rough = 0.8, metal = 0 }) {
  const ref = useRef();
  useLayoutEffect(() => {
    if (!ref.current) return; // an empty room draws no boxes
    const m = new THREE.Matrix4(), c = new THREE.Color();
    items.forEach((it, i) => { ref.current.setMatrixAt(i, m.makeTranslation(...it.p)); ref.current.setColorAt(i, c.set(it.color)); });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
    ref.current.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return (
    <instancedMesh key={items.length} ref={ref} args={[undefined, undefined, items.length]} castShadow receiveShadow>
      <boxGeometry args={size} /><meshStandardMaterial roughness={rough} metalness={metal} />
    </instancedMesh>
  );
}

// Racking filled in proportion to the pallets stored in the room.
function Racks({ room, w, wid }) {
  const { loads, bases, posts, beams, len } = useMemo(() => {
    const cols = Math.max(2, Math.floor((w - 1) / PALLET));
    const length = cols * PALLET, x0 = -length / 2;
    const rand = rng(hashStr(`${wid}/${room.id}`));
    const slots = [];
    for (const z of [-DEPTH / 2 + 1, -DEPTH / 2 + 4.6]) for (let l = 0; l < 3; l++) for (let c = 0; c < cols; c++) slots.push({ x: x0 + (c + 0.5) * PALLET, z, l, k: l * 0.35 + rand() });
    slots.sort((a, b) => a.k - b.k);
    const full = slots.slice(0, Math.round((room.pallets_used / room.pallets_capacity) * slots.length));
    const colors = CARGO[room.kind];
    const uprights = [], rails = [];
    for (const z of [-DEPTH / 2 + 1, -DEPTH / 2 + 4.6]) {
      for (let c = 0; c <= cols; c += 2) for (const dz of [-0.5, 0.5]) uprights.push({ p: [x0 + Math.min(c, cols) * PALLET, 2.05, z + dz], color: '#22303c' });
      for (let l = 1; l < 3; l++) for (const dz of [-0.5, 0.5]) rails.push({ p: [0, l * SHELF, z + dz], color: '#FFD21F' });
    }
    return {
      len: length, posts: uprights, beams: rails,
      bases: full.map((s) => ({ p: [s.x, s.l * SHELF + 0.13, s.z], color: '#a67c4c' })),
      loads: full.map((s) => ({ p: [s.x, s.l * SHELF + 0.68, s.z], color: colors[Math.floor(rand() * colors.length)] })),
    };
  }, [room.id, room.kind, room.pallets_used, room.pallets_capacity, w, wid]);
  return (
    <group>
      <Boxes size={[0.09, 4.1, 0.09]} items={posts} rough={0.5} metal={0.4} />
      <Boxes size={[len, 0.11, 0.06]} items={beams} rough={0.5} metal={0.2} />
      <Boxes size={[1.1, 0.13, 0.95]} items={bases} />
      <Boxes size={[1.06, 0.95, 0.92]} items={loads} />
    </group>
  );
}

function Cooler({ w, fans }) {
  return (
    <group position={[0, WALL - 0.55, -DEPTH / 2 + 0.45]}>
      <Box s={[Math.min(w - 1, fans * 0.95 + 0.3), 0.8, 0.6]} p={[0, 0, 0]} color="#eef2f4" r={0.4} />
      {Array.from({ length: fans }, (_, i) => (
        <mesh key={i} position={[(i - (fans - 1) / 2) * 0.95, 0, 0.31]}><circleGeometry args={[0.32, 28]} /><meshStandardMaterial color="#26313a" roughness={0.6} /></mesh>
      ))}
    </group>
  );
}

// Sliding insulated door between a cold room and the dock.
function ColdDoor({ open, color }) {
  return (
    <group position={[0, 0, DEPTH / 2]}>
      {[-1.15, 1.15].map((x) => <Box key={x} s={[0.14, 2.6, 0.26]} p={[x, 1.3, 0]} color="#59636b" m={0.5} r={0.4} />)}
      <Box s={[2.44, 0.16, 0.26]} p={[0, 2.62, 0]} color={color} />
      <Box s={[2.2, 2.4, 0.12]} p={[open ? 1.9 : 0, 1.25, 0.12]} color="#f4f6f7" r={0.35} />
    </group>
  );
}

function Forklift(props) {
  return (
    <group {...props}>
      <Box s={[1.9, 0.75, 1.05]} p={[0, 0.65, 0]} color="#FFD21F" r={0.35} />
      <Box s={[0.6, 0.55, 1]} p={[-0.62, 1.2, 0]} color="#1c2226" />
      {[[-0.5, 0.48], [0.5, 0.48], [-0.5, -0.48], [0.5, -0.48]].map(([x, z]) => <Box key={`${x}${z}`} s={[0.07, 1.25, 0.07]} p={[x, 1.6, z]} color="#1c2226" />)}
      <Box s={[1.15, 0.07, 1.08]} p={[0, 2.24, 0]} color="#1c2226" />
      {[-0.32, 0.32].map((z) => <Box key={z} s={[0.1, 2.4, 0.1]} p={[1.08, 1.3, z]} color="#3a444c" m={0.6} r={0.4} />)}
      {[-0.28, 0.28].map((z) => <Box key={z} s={[1.1, 0.06, 0.13]} p={[1.65, 0.22, z]} color="#3a444c" m={0.6} r={0.4} />)}
      {[[-0.6, 0.5], [0.6, 0.5], [-0.6, -0.5], [0.6, -0.5]].map(([x, z]) => (
        <mesh key={`w${x}${z}`} position={[x, 0.28, z]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.28, 0.28, 0.18, 20]} /><meshStandardMaterial color="#14181c" roughness={0.9} /></mesh>
      ))}
    </group>
  );
}

function DockFront({ W, bays, open }) {
  const edge = DOCK;
  return (
    <group>
      {bays.map((x, i) => {
        const up = open && i === 0;
        return (
          <group key={x} position={[x, 0, edge]}>
            {[-1.5, 1.5].map((dx) => <Box key={dx} s={[0.24, 3.3, 0.3]} p={[dx, 1.65, 0]} color="#1c2226" />)}
            <Box s={[3.24, 0.3, 0.3]} p={[0, 3.3, 0]} color="#FFD21F" />
            <Box s={[2.76, up ? 0.5 : 3.1, 0.08]} p={[0, up ? 2.9 : 1.58, 0]} color="#e9ecee" r={0.4} />
          </group>
        );
      })}
      {/* low front wall between the dock doors */}
      {[-W / 2, ...bays.map((x) => x + 1.6)].map((from, i) => {
        const to = i < bays.length ? bays[i] - 1.6 : W / 2;
        return to - from > 0.1 && <Box key={from} s={[to - from, CUT, T]} p={[(from + to) / 2, CUT / 2, edge]} color="#f3f3ef" />;
      })}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, edge - 0.9]} receiveShadow><planeGeometry args={[W - 0.6, 0.16]} /><meshStandardMaterial color="#FFD21F" roughness={0.8} /></mesh>
    </group>
  );
}

const TAGS_OFF = { current: 0 };
function DockedTruck({ truck, x }) {
  const variant = useMemo(() => variantFor(truck.vehicle_id, truck), [truck.vehicle_id, truck.route_color, truck.product]);
  const sensors = useMemo(() => sensorLayout(variant.Lb), [variant.Lb]);
  const heatU = useMemo(() => makeHeatUniforms(), []);
  const temps = { rear: truck.temp_rear, mid: truck.temp_mid, front: truck.temp_front };
  const status = Object.fromEntries(Object.entries(temps).map(([k, t]) => [k, zoneLevel(t, limitsOf(truck))]));
  const doors = useRef(0), cut = useRef({ on: false });
  // The dock floor is level with the truck bed, so the yard sits about a metre lower.
  return (
    <group position={[x, YARD, DOCK + 0.5 + variant.Lb / 2]} rotation={[0, -Math.PI / 2, 0]}>
      <ReeferTruck variant={variant} temps={temps} status={status} sensors={sensors.filter((s) => temps[s.key] != null)} heatU={heatU} doorsRef={doors} cutRef={cut} quality="low" tagVis={TAGS_OFF} />
    </group>
  );
}
const YARD = -1.2;

function Room({ item, wid, selected, onSelect, compact }) {
  const { room, cx, cz, w, d } = item;
  const isDock = room.kind === 'dock';
  const color = LEVEL_HEX[room.level];
  const [hover, setHover] = useState(false);
  const staged = useMemo(() => {
    const colors = CARGO.dock, rand = rng(hashStr(`${wid}/staged`));
    return Array.from({ length: isDock ? Math.min(room.pallets_used, 8) : 0 }, (_, i) => ({
      p: [-w / 2 + 1.2 + (i % 4) * 1.4, 0.6, i < 4 ? -1.7 : -0.3], color: colors[Math.floor(rand() * colors.length)],
    }));
  }, [isDock, room.pallets_used, w, wid]);
  return (
    <group position={[cx, 0, cz]}
      onClick={(e) => { if (e.delta > 6) return; e.stopPropagation(); onSelect(room.id); }}
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ''; }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} receiveShadow>
        <planeGeometry args={[w, d]} /><meshStandardMaterial color={TINT[room.level] || FLOOR[room.kind]} roughness={0.45} />
      </mesh>
      {(selected || hover) && [[0, d / 2 - 0.2, w - 0.3, 0.16], [0, -d / 2 + 0.2, w - 0.3, 0.16], [-w / 2 + 0.2, 0, 0.16, d - 0.3], [w / 2 - 0.2, 0, 0.16, d - 0.3]].map(([x, z, a, b], i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.03, z]}><planeGeometry args={[a, b]} /><meshBasicMaterial color={selected ? '#111111' : '#8d8b83'} toneMapped={false} /></mesh>
      ))}
      {isDock ? (
        <>
          <Boxes size={[1.06, 0.95, 0.92]} items={staged} />
          <Forklift position={[w / 2 - 3.2, 0, -1]} rotation={[0, 0.5, 0]} />
        </>
      ) : (
        <>
          <Racks room={room} w={w} wid={wid} />
          <Cooler w={w} fans={room.kind === 'blast' ? 4 : 2} />
          <ColdDoor open={room.door_open} color={color} />
          <mesh position={[0, WALL + 0.06, -d / 2]}><boxGeometry args={[w - 0.3, 0.14, 0.24]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
        </>
      )}
      <Html position={isDock ? [w / 2 - 3, 3.1, 0] : [0, WALL + 1.1, -d / 2]} center zIndexRange={[8, 0]}>
        <button type="button" className={`wh-tag ${room.level} ${selected ? 'on' : ''} ${compact ? 'mini' : ''}`} aria-pressed={selected} aria-label={`${room.name}, ${deg(room.temp)}`} onClick={() => onSelect(room.id)}>
          {!compact && <span>{room.name}</span>}{room.temp == null ? <i>No sensor</i> : <b>{deg(room.temp)}</b>}
        </button>
      </Html>
    </group>
  );
}

// Backs the camera off until the building (and the docked truck) fits, then slides the picture so
// it sits in the middle of the space under the title, whatever the shape of the stage.
function Frame({ W, hasTruck }) {
  const { camera, size, invalidate } = useThree();
  const controls = useThree((s) => s.controls);
  useLayoutEffect(() => {
    const target = new THREE.Vector3(...TARGET);
    const dir = new THREE.Vector3(-0.42, 0.6, 0.82).normalize();
    const pts = [];
    for (const x of [-W / 2, W / 2]) pts.push([x, WALL + 1.6, -DEPTH], [x, YARD, -DEPTH], [x, YARD, DOCK]);
    if (hasTruck) { const x = -W / 2 + W / (2 * bayCount(W)); pts.push([x - 1.3, YARD, DOCK + 9.5], [x + 1.3, YARD, DOCK + 9.5]); }
    camera.clearViewOffset();
    const top = Math.min(0.26, 72 / size.height), bottom = 0.03, room = { w: 1.88, h: 2 * (1 - top - bottom) };
    let box;
    for (let dist = 24; dist < 140; dist += 1) {
      camera.position.copy(dir).multiplyScalar(dist).add(target);
      camera.lookAt(target); camera.updateMatrixWorld();
      box = new THREE.Box2().setFromPoints(pts.map((p) => { const v = new THREE.Vector3(...p).project(camera); return new THREE.Vector2(v.x, v.y); }));
      if (box.max.x - box.min.x <= room.w && box.max.y - box.min.y <= room.h) break;
    }
    const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2 + (top - bottom);
    camera.setViewOffset(size.width, size.height, (cx * size.width) / 2, (-cy * size.height) / 2, size.width, size.height);
    controls?.update();
    invalidate();
  }, [W, hasTruck, size.width, size.height, camera, controls, invalidate]);
  return null;
}
const bayCount = (W) => (W > 20 ? 3 : 2);
const TARGET = [0, 0.9, 0.6];

const coarse = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

export default function Warehouse3D({ warehouse, selected, onSelect }) {
  const { W, placed } = useMemo(() => layoutRooms(warehouse.rooms), [warehouse.rooms]);
  const bays = useMemo(() => { const n = bayCount(W); return Array.from({ length: n }, (_, i) => -W / 2 + (W / n) * (i + 0.5)); }, [W]);
  const truck = warehouse.trucks.incoming[0];
  const dock = warehouse.rooms.find((r) => r.kind === 'dock');
  const box = useRef(null);
  const [compact, setCompact] = useState(false);
  const [touch] = useState(coarse);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setCompact(e.contentRect.width < 560));
    o.observe(box.current); return () => { o.disconnect(); document.body.style.cursor = ''; };
  }, []);
  return (
    <div className="wh-canvas" ref={box}>
      {/* draws only when something changes, so an open tab does not keep the graphics card busy */}
      <Canvas shadows frameloop="demand" dpr={[1, 2]} camera={{ fov: 30, near: 1, far: 220 }} style={{ touchAction: 'pan-y' }}
        gl={{ antialias: true, alpha: true }} onCreated={({ gl }) => { gl.toneMappingExposure = 0.8; }}>
        <Frame W={W} hasTruck={!!truck} />
        <hemisphereLight args={['#ffffff', '#c9d6df', 0.35]} />
        <directionalLight position={[-12, 20, 14]} intensity={2} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.05}
          shadow-camera-left={-22} shadow-camera-right={22} shadow-camera-top={20} shadow-camera-bottom={-20} shadow-camera-near={1} shadow-camera-far={60} />
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={2.2} position={[0, 10, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[20, 20, 1]} />
          <Lightformer form="rect" intensity={1.1} position={[-12, 4, 6]} rotation={[0, Math.PI / 2.4, 0]} scale={[12, 6, 1]} color="#fff6ea" />
        </Environment>

        {/* building: slab, tall back wall, low cut walls everywhere else */}
        <Box s={[W + 0.6, -YARD, DEPTH + DOCK + 0.4]} p={[0, YARD / 2 - 0.02, (DOCK - DEPTH) / 2]} color="#b9b7af" r={0.9} />
        <Box s={[W + T, WALL, T]} p={[0, WALL / 2, -DEPTH - T / 2]} color="#f7f8f8" r={0.5} />
        {[-W / 2, W / 2].map((x) => <Box key={x} s={[T, CUT, DEPTH + DOCK]} p={[x, CUT / 2, (DOCK - DEPTH) / 2]} color="#f3f3ef" />)}
        {placed.filter((p) => p.room.kind !== 'dock').map((p, i, all) => (
          <group key={p.room.id}>
            {i < all.length - 1 && <Box s={[T, CUT, DEPTH]} p={[p.cx + p.w / 2, CUT / 2, -DEPTH / 2]} color="#f3f3ef" />}
            {[-1, 1].map((s) => { const len = p.w / 2 - 1.22; return <Box key={s} s={[len, CUT, T]} p={[p.cx + s * (1.22 + len / 2), CUT / 2, 0]} color="#f3f3ef" />; })}
          </group>
        ))}
        <DockFront W={W} bays={bays} open={dock?.door_open} />
        {placed.map((p) => <Room key={p.room.id} item={p} wid={warehouse.id} selected={selected === p.room.id} onSelect={onSelect} compact={compact} />)}
        {truck && <Suspense fallback={null}><DockedTruck key={truck.vehicle_id} truck={truck} x={bays[0]} /></Suspense>}
        <ContactShadows key={`${warehouse.id}-${!!truck}`} position={[0, YARD + 0.01, 2]} scale={46} blur={2.6} opacity={0.35} far={6} resolution={512} frames={2} />
        <OrbitControls makeDefault enabled={!touch} enablePan={false} enableZoom={false} target={TARGET}
          minAzimuthAngle={-1.1} maxAzimuthAngle={1.1} minPolarAngle={0.45} maxPolarAngle={1.25} />
      </Canvas>
    </div>
  );
}
