/* FrostGuard 3D layer (Three.js).
   - [data-truck3d="login"]  : interactive truck you can drag to rotate (sign-in page)
   - [data-truck3d] (other)  : gently swaying truck (loading screen)
   - #truckStage             : fleet of distinct trucks, each labelled with its vehicle
                               number. Tap a truck, then FRONT / MIDDLE / REAR; the camera
                               glides to that zone and shows its live temperature.
   Reads temperatures from /api/fleet/state. Does not change auth, Supabase or telemetry code. */
(async function () {
  let THREE, OrbitControls;
  try {
    THREE = await import('three');
    ({ OrbitControls } = await import('three/addons/controls/OrbitControls.js'));
  } catch (e) {
    console.warn('3D layer unavailable', e);
    return;
  }
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const PALETTE = [0x0a8fb8, 0x12a36a, 0x6b5cd6, 0xd98a00, 0xd92d3f, 0x0b6e8f, 0x8b5cf6, 0x2a9d8f];
  const STATUS = { ok: 0x12a36a, warn: 0xc98100, crit: 0xd92d3f, none: 0x8497a8 };
  const ZONES = [
    { key: 'front', label: 'FRONT', field: 'temp_front', sub: 'Chiller air outlet' },
    { key: 'mid', label: 'MIDDLE', field: 'temp_mid', sub: 'Cargo core' },
    { key: 'rear', label: 'REAR', field: 'temp_rear', sub: 'Back door zone' },
  ];
  const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const statusOf = (t) => (t == null ? 'none' : t <= -18 ? 'ok' : t <= -15 ? 'warn' : 'crit');

  function makeRenderer(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(dpr);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.setClearColor(0x000000, 0);
    return r;
  }
  function lights(scene) {
    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(4, 7, 6); scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fe9ff, 0.6); fill.position.set(-6, 3, -4); scene.add(fill);
  }
  // Run fn(dt, t) only while the element is on screen and the tab is visible.
  function loopWhileVisible(el, fn) {
    let visible = true, last = performance.now(), t0 = last;
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(el);
    (function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.1); last = now;
      if (!visible || document.hidden) return;
      fn(dt, (now - t0) / 1000);
    })(last);
  }
  function fitTo(renderer, camera, el) {
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function makeLabel(text, color) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = 'rgba(255,255,255,0.96)';
    x.beginPath(); x.roundRect(8, 14, 496, 100, 22); x.fill();
    x.lineWidth = 8; x.strokeStyle = '#' + color.toString(16).padStart(6, '0'); x.stroke();
    x.fillStyle = '#0b1b2b'; x.font = '700 58px ui-monospace, Menlo, monospace';
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 256, 66);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(3.4, 0.85, 1);
    sprite.renderOrder = 10;
    return sprite;
  }

  // One reefer truck. Colour and cargo length differ per vehicle; vehicle number is on top.
  function buildTruck(vid, label, color) {
    const L = [2.9, 3.4, 3.9][hash(vid) % 3];
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0xf4fafd, roughness: 0.35, metalness: 0.1 });
    const accent = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 0.2, metalness: 0.4 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x25313d, roughness: 0.8 });
    const hub = new THREE.MeshStandardMaterial({ color: 0xc9d6df, roughness: 0.3, metalness: 0.7 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    const cx = -0.6, cargoEnd = cx + L / 2, cabX = cargoEnd + 0.55;
    add(new THREE.BoxGeometry(L, 1.9, 1.9), body, cx, 0.45, 0);            // cargo box
    add(new THREE.BoxGeometry(L + 0.02, 0.14, 1.92), accent, cx, -0.42, 0); // livery stripe
    add(new THREE.BoxGeometry(1.1, 1.4, 1.8), accent, cabX, -0.05, 0);      // cab
    add(new THREE.BoxGeometry(0.06, 0.62, 1.5), glass, cabX + 0.56, 0.25, 0); // windscreen
    add(new THREE.BoxGeometry(0.9, 0.5, 0.06), glass, cx + 0.2, 1.2, 0.97); // side window
    add(new THREE.BoxGeometry(0.5, 0.28, 0.5), body, cargoEnd - 0.25, 1.42, 0); // reefer unit
    const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 28);
    const hubG = new THREE.CylinderGeometry(0.18, 0.18, 0.34, 16);
    const rear = cx - L / 2 + 0.7;
    const axles = L > 3.3 ? [rear, rear + 0.55, cabX + 0.35] : [rear, cabX + 0.35];
    for (const x of axles) for (const z of [-1.0, 1.0]) {
      const w = add(wheel, tyre, x, -1.05, z); w.rotation.x = Math.PI / 2;
      const h = add(hubG, hub, x, -1.05, z); h.rotation.x = Math.PI / 2;
    }
    // Zone markers, placed along the body: FRONT near the chiller outlet, REAR at the door.
    const zonePos = {
      front: new THREE.Vector3(cargoEnd - 0.35, 0.45, 0),
      mid: new THREE.Vector3(cx, 0.45, 0),
      rear: new THREE.Vector3(cx - L / 2 + 0.35, 0.45, 0),
    };
    g.userData = { vid, L, zonePos, markers: {} };
    for (const z of ZONES) {
      const holder = new THREE.Group(); holder.position.copy(zonePos[z.key]); g.add(holder);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 20),
        new THREE.MeshBasicMaterial({ color: STATUS.none }));
      core.userData = { vid, zone: z.key, marker: true };
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 20),
        new THREE.MeshBasicMaterial({ color: STATUS.none, transparent: true, opacity: 0.22, depthWrite: false }));
      holder.add(core); holder.add(halo);
      g.userData.markers[z.key] = { core, halo };
    }
    const tag = makeLabel(label, color);
    tag.position.set(cx, 2.05, 0);
    g.add(tag);
    return g;
  }

  // ---------- 1. Login: interactive truck (drag to rotate) ----------
  document.querySelectorAll('[data-truck3d="login"]').forEach((el) => {
    const canvas = document.createElement('canvas');
    canvas.className = 'truck3d-canvas'; canvas.style.touchAction = 'none';
    el.appendChild(canvas);
    const r = makeRenderer(canvas);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    cam.position.set(0, 1.5, 12);
    lights(scene);
    const truck = buildTruck('FROSTGUARD', 'FROSTGUARD', 0x0a8fb8);
    truck.scale.setScalar(0.95);
    scene.add(truck);
    const controls = new OrbitControls(cam, canvas);
    controls.enablePan = false;
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.minDistance = 7; controls.maxDistance = 16;
    controls.minPolarAngle = 1.0; controls.maxPolarAngle = 1.85;
    controls.target.set(0, 0, 0);
    controls.autoRotate = !reduce; controls.autoRotateSpeed = 0.8;
    controls.addEventListener('start', () => { controls.autoRotate = false; });
    const resize = () => fitTo(r, cam, el);
    window.addEventListener('resize', resize); resize();
    loopWhileVisible(el, (dt) => { controls.update(); r.render(scene, cam); });
  });

  // ---------- 2. Other decorative trucks (loading screen) ----------
  document.querySelectorAll('[data-truck3d]:not([data-truck3d="login"])').forEach((el) => {
    const canvas = document.createElement('canvas');
    canvas.className = 'truck3d-canvas'; el.appendChild(canvas);
    const r = makeRenderer(canvas);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    cam.position.set(0, 1.6, 11); cam.lookAt(0, 0, 0);
    lights(scene);
    const truck = buildTruck('', '', 0x0a8fb8);
    truck.scale.setScalar(0.9); scene.add(truck);
    const resize = () => fitTo(r, cam, el);
    window.addEventListener('resize', resize); resize();
    loopWhileVisible(el, (dt, t) => {
      if (reduce) return;
      truck.rotation.y = Math.sin(t * 0.45) * 0.55;
      truck.position.y = Math.sin(t * 1.3) * 0.07;
      r.render(scene, cam);
    });
  });

  // ---------- 3. Fleet stage in Temperature Intelligence ----------
  const stageEl = document.getElementById('truckStage');
  if (stageEl) {
    const chipsEl = document.getElementById('zoneChips');
    const selEl = document.getElementById('stageSel');
    const canvas = document.createElement('canvas');
    canvas.className = 'truck3d-canvas stage-canvas';
    stageEl.appendChild(canvas);
    const r = makeRenderer(canvas);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    lights(scene);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64),
      new THREE.MeshBasicMaterial({ color: 0xdcecf4, transparent: true, opacity: 0.55 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -1.55; scene.add(ground);
    const grid = new THREE.GridHelper(60, 60, 0x9cc7d8, 0xcde4ee);
    grid.position.y = -1.54; grid.material.transparent = true; grid.material.opacity = 0.5; scene.add(grid);

    const trucks = {};        // vid -> group
    const fleet = {};         // vid -> latest state
    let selected = null;
    const look = new THREE.Vector3(0, 0.3, 0), camGoal = new THREE.Vector3(0, 2.6, 16);
    const lookGoal = new THREE.Vector3(0, 0.3, 0);
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    function layout() {
      const ids = Object.keys(fleet).sort();
      const span = 7.2 * (ids.length - 1);
      ids.forEach((vid, i) => {
        const g = trucks[vid]; if (!g) return;
        g.userData.targetX = -span / 2 + i * 7.2;
      });
      if (!selected && ids.length) selectVehicle(ids[0], false);
      else if (selected) focusTruck(false);
    }
    function ensureTruck(vid) {
      if (trucks[vid]) return trucks[vid];
      const f = fleet[vid] || {};
      const color = PALETTE[hash(vid) % PALETTE.length];
      const g = buildTruck(vid, vid, color);
      g.position.x = 0;
      scene.add(g); trucks[vid] = g;
      return g;
    }
    function focusTruck(animate) {
      const g = trucks[selected]; if (!g) return;
      const wp = new THREE.Vector3(); g.getWorldPosition(wp);
      lookGoal.set(wp.x, 0.3, 0);
      camGoal.set(wp.x + 0.5, 2.4, 9.5);
      if (!animate) { look.copy(lookGoal); cam.position.copy(camGoal); }
    }
    function flyToZone(vid, zoneKey) {
      const g = trucks[vid]; if (!g) return;
      const wp = g.userData.zonePos[zoneKey].clone();
      g.localToWorld(wp);
      lookGoal.copy(wp);
      camGoal.set(wp.x + 0.2, wp.y + 1.1, wp.z + 3.4);
    }
    function selectVehicle(vid, animate = true) {
      selected = vid;
      focusTruck(animate);
      renderPanels();
    }

    function renderPanels() {
      if (selEl) {
        const f = fleet[selected];
        selEl.textContent = f ? `${selected} · ${f.name || ''}` : '—';
      }
      if (chipsEl) {
        const f = fleet[selected] || {};
        chipsEl.innerHTML = ZONES.map((z) => {
          const t = f[z.field];
          const st = statusOf(t);
          return `<button class="zone-chip st-${st}" data-zone="${z.key}" type="button">
            <span class="zc-l">${z.label}</span>
            <b class="zc-t">${t == null ? '—' : Number(t).toFixed(1)}<small>°C</small></b>
            <span class="zc-s">${z.sub}</span></button>`;
        }).join('');
      }
    }

    // Pull live temperatures from the existing state API
    async function refresh() {
      try {
        const res = await fetch('/api/fleet/state', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        Object.assign(fleet, data.fleet || {});
        for (const vid of Object.keys(data.fleet || {})) {
          const g = ensureTruck(vid);
          const f = fleet[vid];
          for (const z of ZONES) {
            const m = g.userData.markers[z.key];
            const c = STATUS[statusOf(f[z.field])];
            m.core.material.color.setHex(c); m.halo.material.color.setHex(c);
          }
        }
        layout();
        renderPanels();
      } catch (e) { /* keep last good frame */ }
    }

    // Pointer: tap (not drag) selects a truck or a zone marker
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
      const rect = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, cam);
      const markers = Object.values(trucks).flatMap((g) => Object.values(g.userData.markers).map((m) => m.core));
      const hit = raycaster.intersectObjects(markers, false)[0];
      if (hit && hit.object.userData.vid) {
        const { vid, zone } = hit.object.userData;
        if (vid !== selected) selectVehicle(vid, true);
        flyToZone(vid, zone);
        return;
      }
      const bodies = Object.values(trucks);
      const bodyHit = raycaster.intersectObjects(bodies, true)[0];
      if (bodyHit) {
        let o = bodyHit.object; while (o && !(o.userData && o.userData.vid)) o = o.parent;
        if (o) selectVehicle(o.userData.vid, true);
      }
    });
    if (chipsEl) chipsEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-zone]'); if (!b || !selected) return;
      flyToZone(selected, b.dataset.zone);
    });

    const resize = () => fitTo(r, cam, stageEl);
    window.addEventListener('resize', resize); resize();
    loopWhileVisible(stageEl, (dt, t) => {
      const k = 1 - Math.exp(-dt * 4.2);                 // smooth, no overshoot
      look.lerp(lookGoal, k); cam.position.lerp(camGoal, k);
      cam.lookAt(look);
      for (const [vid, g] of Object.entries(trucks)) {
        if (g.userData.targetX != null) g.position.x += (g.userData.targetX - g.position.x) * k;
        g.rotation.y = reduce ? 0 : Math.sin(t * 0.5 + hash(vid) % 7) * 0.05;
        const pulse = 1 + 0.12 * Math.sin(t * 2.4);
        if (vid === selected) for (const m of Object.values(g.userData.markers)) m.halo.scale.setScalar(pulse);
      }
      r.render(scene, cam);
    });
    refresh();
    setInterval(refresh, 2000);
  }
})();
