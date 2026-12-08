/* FrostGuard 3D layer: Three.js background particles, a 3D reefer truck, and
   pause-when-offscreen. Loads three.js from a CDN; if that fails, the UI still
   works without it. Does not touch telemetry, auth or API code. */
(async function () {
  let THREE;
  try {
    THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
  } catch (e) {
    console.warn('3D layer unavailable', e);
    return;
  }
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  function makeRenderer(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(dpr);
    r.outputColorSpace = THREE.SRGBColorSpace;
    return r;
  }

  // Keeps a renderer sized to its element and reports whether it is on screen.
  function fit(renderer, camera, el) {
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function lights(scene) {
    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(4, 6, 6); scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fe7ff, 0.7); rim.position.set(-5, 2, -3); scene.add(rim);
  }

  // ---------- 1. Background: drifting ice-crystal particles ----------
  const bg = document.getElementById('bg3d');
  if (bg && !reduce) {
    const r = makeRenderer(bg);
    r.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
    cam.position.z = 32;
    const N = 320, pos = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) pos[i] = (Math.random() - 0.5) * 70;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0x0a8fb8, size: 0.22, transparent: true, opacity: 0.35, depthWrite: false,
    }));
    scene.add(pts);
    const resize = () => fit(r, cam, bg);
    window.addEventListener('resize', resize); resize();
    let visible = true;
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(bg);
    (function loop() {
      requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      pts.rotation.y += 0.0007; pts.rotation.x += 0.0003;
      r.render(scene, cam);
    })();
  }

  // ---------- 2. 3D reefer truck (built from primitives) ----------
  function buildTruck() {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf4fafd, roughness: 0.35, metalness: 0.1 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x0a8fb8, roughness: 0.4, metalness: 0.2 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 0.2, metalness: 0.4 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x25313d, roughness: 0.8 });
    const hub = new THREE.MeshStandardMaterial({ color: 0xc9d6df, roughness: 0.3, metalness: 0.7 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };

    add(new THREE.BoxGeometry(3.4, 1.9, 1.9), white, -0.6, 0.45, 0);         // cargo box
    add(new THREE.BoxGeometry(3.42, 0.14, 1.92), blue, -0.6, -0.42, 0);      // chassis stripe
    add(new THREE.BoxGeometry(1.1, 1.4, 1.8), blue, 2.0, -0.05, 0);          // cab
    add(new THREE.BoxGeometry(0.06, 0.62, 1.5), glass, 2.56, 0.25, 0);       // windscreen
    add(new THREE.BoxGeometry(0.9, 0.5, 0.06), glass, -0.2, 1.2, 0.97);     // cargo door window
    add(new THREE.BoxGeometry(0.5, 0.25, 0.45), white, -1.9, 1.4, 0);        // reefer unit
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 28);
    const hubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.34, 16);
    for (const x of [-1.5, 0.6, 2.2]) for (const z of [-1.0, 1.0]) {
      const w = add(wheelGeo, tyre, x, -1.05, z); w.rotation.x = Math.PI / 2;
      const h = add(hubGeo, hub, x, -1.05, z); h.rotation.x = Math.PI / 2;
    }
    g.userData.spin = 0;
    return g;
  }

  document.querySelectorAll('[data-truck3d]').forEach((el) => {
    if (reduce) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'truck3d-canvas';
    el.appendChild(canvas);
    const r = makeRenderer(canvas);
    r.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    cam.position.set(0, 1.6, 11);
    cam.lookAt(0, 0, 0);
    lights(scene);
    const truck = buildTruck();
    truck.scale.setScalar(0.9);
    scene.add(truck);
    const resize = () => fit(r, cam, el);
    window.addEventListener('resize', resize); resize();
    let visible = true;
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(el);
    const t0 = performance.now();
    (function loop(now) {
      requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      const t = (now - t0) / 1000;
      truck.rotation.y = Math.sin(t * 0.45) * 0.55;          // gentle sway
      truck.position.y = Math.sin(t * 1.3) * 0.07;           // float
      r.render(scene, cam);
    })(performance.now());
  });
})();
