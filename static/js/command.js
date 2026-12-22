/* FrostGuard Command Centre
 * All numbers on screen come from the Flask API (/api/fleet/state, /api/telemetry/history,
 * /api/db/status). Nothing here invents readings: events in the activity feed are derived
 * from changes between consecutive server snapshots. */
(() => {
  'use strict';

  // ------------------------------------------------------------------ helpers
  const $ = (id) => document.getElementById(id);
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const isNum = (n) => typeof n === 'number' && isFinite(n);
  const f1 = (n) => (isNum(n) ? n.toFixed(1) : '—');
  const fT = (n) => (isNum(n) ? (n < 0 ? '−' : '') + Math.abs(n).toFixed(1) : '—');
  const sgn = (n) => (isNum(n) ? (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toFixed(1) : '—');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ic = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;
  const hhmmss = (d = new Date()) => d.toLocaleTimeString('en-GB', { hour12: false });
  const inr = (n) => (isNum(n) ? '₹' + (n >= 1e5 ? (n / 1e5).toFixed(2) + ' L' : n.toLocaleString('en-IN')) : '—');
  const tpl = document.createElement('template');
  const h = (html) => { tpl.innerHTML = html.trim(); return tpl.content.firstElementChild; };
  const F = (el) => (el._f ||= Object.fromEntries([...el.querySelectorAll('[data-f]')].map((x) => [x.dataset.f, x])));
  const txt = (node, s) => { if (node && node.textContent !== String(s)) node.textContent = s; };
  const cls = (node, c) => { if (node && node.className !== c) node.className = c; };
  const ago = (sec) => (sec < 1 ? 'now' : sec < 60 ? `${Math.round(sec)}s ago` : sec < 3600 ? `${Math.floor(sec / 60)}m ago` : `${Math.floor(sec / 3600)}h ago`);

  /** Keep one DOM node per key and update it in place (no flicker, clicks never land on a replaced node). */
  function syncRows(container, items, keyFn, create, update) {
    const existing = new Map();
    [...container.children].forEach((c) => { if (c.dataset.key) existing.set(c.dataset.key, c); else c.remove(); });
    let prev = null;
    items.forEach((item) => {
      const k = keyFn(item);
      let el = existing.get(k);
      if (!el) { el = create(item); el.dataset.key = k; }
      existing.delete(k);
      update(el, item);
      const want = prev ? prev.nextSibling : container.firstChild;
      if (el !== want) container.insertBefore(el, want);
      prev = el;
    });
    existing.forEach((el) => el.remove());
  }

  // ------------------------------------------------------------------ settings
  const DEFAULTS = { setpoint: -18, band: 1.0, critical: -10, poll: 1500, autofit: true, hubs: true, audio: false, geo: '' };
  let S;
  try { S = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('fg_settings') || '{}') }; } catch { S = { ...DEFAULTS }; }
  if (!S.geo) { const old = (localStorage.getItem('geoapify_api_key') || '').trim(); if (old.length > 10) S.geo = old; }
  const saveSettings = () => localStorage.setItem('fg_settings', JSON.stringify(S));

  const USER = window.FG_USER && window.FG_USER.name ? window.FG_USER : { name: 'Operator', role: 'Fleet Administrator', avatar: 'O' };

  // ------------------------------------------------------------------ state
  let state = null;          // last /api/fleet/state payload
  let receivedAt = 0;        // Date.now() when it arrived
  let selected = null;       // vehicle id
  let view = 'command';
  let failCount = 0;
  let streamMode = 'connecting';
  let prevSnap = null;
  let pollTimer = null;
  let dbStatus = null;
  let mapFilter = 'all';
  let tripFilter = 'all';
  const ranges = { cc: 'live', t: 'live' };
  const histCache = {};
  const histLoading = {};
  const lastSensorEvent = {};
  let lastBeep = 0;

  // status of a single zone temperature against this screen's thresholds
  const zoneStatus = (t) => (!isNum(t) ? 'off' : t > S.setpoint ? 'crit' : t > S.setpoint - S.band ? 'warn' : 'ok');
  const zoneLabel = (t) => (!isNum(t) ? 'NO DATA' : t >= S.critical ? 'THAW RISK' : t > S.setpoint ? 'EXCURSION' : t > S.setpoint - S.band ? 'APPROACHING' : 'IN RANGE');
  // overall vehicle status from the server's classification
  const vStatus = (v) => (v.alert_level === 'Critical' || v.door_status === 'Open' ? 'crit' : v.alert_level === 'Warning' ? 'warn' : 'ok');
  const vLabel = (v) => (v.alert_level === 'Critical' ? (v.condition || 'Critical') : v.door_status === 'Open' ? 'Door open' : v.alert_level === 'Warning' ? 'Warning' : v.speed_kmh > 0 ? 'In transit' : 'Stationary');
  const isSensor = (v) => v.data_source === 'sensor';
  const maxZone = (v) => Math.max(v.temp_front, v.temp_mid, v.temp_rear);
  const fleetList = () => (state && state.fleet ? Object.values(state.fleet) : []);
  const routeEnds = (name) => {
    const parts = String(name || '').replace(/\(.*?\)/g, '').split(/->|→/).map((s) => s.trim()).filter(Boolean);
    return [parts[0] || '—', parts[parts.length - 1] || '—'];
  };
  const serverNow = () => (state && isNum(state.server_time) ? state.server_time + (Date.now() - receivedAt) / 1000 : Date.now() / 1000);

  // ------------------------------------------------------------------ toasts & events
  function toast(msg, kind = '') {
    const t = h(`<div class="toast ${kind}">${msg}</div>`);
    $('toasts').appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3600);
  }

  const FEEDS = [{ id: 'feedCC', max: 60 }, { id: 'feedAll', max: 300 }];
  let eventCount = 0;
  function addEvent(level, iconName, html, sub = '', when = null) {
    eventCount++;
    const time = when || hhmmss();
    FEEDS.forEach(({ id, max }) => {
      const box = $(id);
      if (!box) return;
      const empty = box.querySelector('.empty-state');
      if (empty) empty.remove();
      box.prepend(h(`<div class="ev ${level} new"><span class="et">${esc(time)}</span><span class="ei">${ic(iconName)}</span><div><div class="em">${html}</div>${sub ? `<div class="es">${sub}</div>` : ''}</div></div>`));
      while (box.children.length > max) box.lastElementChild.remove();
    });
  }
  function feedEmpty() {
    FEEDS.forEach(({ id }) => { const b = $(id); if (b && !b.children.length) b.innerHTML = `<div class="empty-state">${ic('activity')}Waiting for fleet events…</div>`; });
  }

  /** Compare two server snapshots and log what changed. */
  function diffEvents(prev, cur) {
    Object.values(cur.fleet).forEach((v) => {
      const p = prev[v.vehicle_id];
      const id = `<b>${esc(v.vehicle_id)}</b>`;
      if (!p) return;
      if (p.data_source !== v.data_source) {
        if (isSensor(v)) addEvent('cyan', 'signal', `${id} ESP32 sensor connected`, 'Live sensor readings replace the simulation');
        else addEvent('warn', 'signal-off', `${id} ESP32 sensor disconnected`, `No reading for ${state.sensor_timeout_sec || 30}s — back on simulated feed`);
      }
      if (p.alert_level !== v.alert_level) {
        const z = `F ${fT(v.temp_front)} · M ${fT(v.temp_mid)} · R ${fT(v.temp_rear)} °C`;
        if (v.alert_level === 'Critical') addEvent('crit', 'alert', `${id} temperature excursion — ${esc(v.condition)}`, z);
        else if (v.alert_level === 'Warning') addEvent('warn', 'temp', `${id} approaching limit — warmest zone ${fT(maxZone(v))} °C`, z);
        else addEvent('ok', 'check', `${id} back within safe range`, z);
      }
      if (p.door_status !== v.door_status) {
        if (v.door_status === 'Open') addEvent('crit', 'door', `${id} cargo door opened`, `Rear zone ${fT(v.temp_rear)} °C`);
        else addEvent('ok', 'door', `${id} cargo door closed`);
      }
      if (p.speed_kmh > 0 && v.speed_kmh === 0) addEvent('', 'stop', `${id} stopped`, esc(v.route_name));
      else if (p.speed_kmh === 0 && v.speed_kmh > 0) addEvent('', 'move', `${id} moving — ${Math.round(v.speed_kmh)} km/h`, esc(v.route_name));
      if (p.trip_id !== v.trip_id) addEvent('ok', 'pin', v.trip_id ? `${id} started a trip` : `${id} ended its trip`, esc(v.route_name));
      else if (isNum(p.progress) && isNum(v.progress)) {
        if (v.progress < p.progress - 0.5) addEvent('ok', 'pin', `${id} reached ${esc(routeEnds(v.route_name)[1])}`, 'Trip complete — next run started');
        else [0.25, 0.5, 0.75].forEach((m) => { if (p.progress < m && v.progress >= m) addEvent('', 'route', `${id} passed ${m * 100}% of route`, `${esc(routeEnds(v.route_name)[0])} → ${esc(routeEnds(v.route_name)[1])}`); });
      }
      if (isSensor(v) && v.sensor_last_seen && v.sensor_last_seen !== p.sensor_last_seen) {
        const now = Date.now();
        if (!lastSensorEvent[v.vehicle_id] || now - lastSensorEvent[v.vehicle_id] > 15000) {
          lastSensorEvent[v.vehicle_id] = now;
          addEvent('cyan', 'chip', `${id} ESP32 reading`, `F ${fT(v.temp_front)} · M ${fT(v.temp_mid)} · R ${fT(v.temp_rear)} °C · ${f1(v.humidity)}% RH`);
        }
      }
    });
  }
  const snap = (d) => Object.fromEntries(Object.values(d.fleet).map((v) => [v.vehicle_id, {
    data_source: v.data_source, alert_level: v.alert_level, door_status: v.door_status, speed_kmh: v.speed_kmh,
    progress: v.progress, sensor_last_seen: v.sensor_last_seen,
  }]));

  // ------------------------------------------------------------------ polling
  async function poll() {
    clearTimeout(pollTimer);
    try {
      const r = await fetch(`/api/fleet/state${selected ? `?vehicle_id=${encodeURIComponent(selected)}` : ''}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (d.offline || !d.fleet) throw Object.assign(new Error('offline'), { offline: true });
      const first = !state;
      state = d; receivedAt = Date.now();
      if (first) onFirstData();
      else if (prevSnap) diffEvents(prevSnap, d);
      prevSnap = snap(d);
      if (failCount >= 2 || streamMode === 'offline') addEvent('ok', 'signal', 'Telemetry stream restored');
      failCount = 0; setStream('ok');
      render();
    } catch (e) {
      failCount++;
      const mode = e.offline || !navigator.onLine ? 'offline' : failCount >= 2 ? 'down' : 'retry';
      if (mode !== streamMode && (mode === 'down' || mode === 'offline')) addEvent('crit', 'signal-off', mode === 'offline' ? 'Network offline' : 'Telemetry stream lost', 'Showing the last data received');
      setStream(mode);
      if (!state && failCount >= 3) $('bootMsg').textContent = 'SERVER UNREACHABLE — RETRYING';
    } finally {
      pollTimer = setTimeout(poll, document.hidden ? Math.max(S.poll, 5000) : S.poll);
    }
  }

  function setStream(mode) {
    streamMode = mode;
    const map = { ok: ['ok pulse', 'STREAM NOMINAL'], retry: ['warn pulse', 'RECONNECTING'], down: ['crit pulse', 'STREAM LOST'], offline: ['crit', 'OFFLINE'], connecting: ['off', 'CONNECTING'] };
    const [d, t] = map[mode] || map.connecting;
    cls($('sysDot'), `dot ${d}`); txt($('sysText'), t);
    const banner = $('streamBanner');
    if ((mode === 'down' || mode === 'offline') && state) {
      banner.className = 'banner crit';
      txt($('streamBannerText'), `${mode === 'offline' ? 'You are offline' : 'Telemetry stream interrupted'} — showing data from ${hhmmss(new Date(receivedAt))}. Retrying every ${S.poll / 1000}s.`);
    } else if ((mode === 'down' || mode === 'offline') && !state) {
      banner.className = 'banner crit'; txt($('streamBannerText'), 'Cannot reach the FrostGuard server. Retrying…');
    } else banner.className = 'banner warn hide';
  }

  async function pollDb() {
    try {
      const r = await fetch('/api/db/status', { cache: 'no-store' });
      if (!r.ok) throw 0;
      const d = await r.json();
      if (d.offline) throw 0;
      const was = dbStatus;
      dbStatus = d;
      if (!was) addEvent(d.connected ? 'cyan' : 'warn', 'db', d.connected ? 'Supabase connected' : d.configured ? 'Supabase configured but not connected' : 'Supabase not configured', d.connected ? `${d.saved_rows} rows saved this server session` : esc(d.error || 'Readings are kept in memory only'));
      else if (was.connected !== d.connected) addEvent(d.connected ? 'ok' : 'crit', 'db', d.connected ? 'Supabase reconnected' : 'Supabase connection lost', esc(d.error || ''));
      renderDb();
    } catch { /* keep last known */ }
    setTimeout(pollDb, 10000);
  }

  function onFirstData() {
    selected = state.active_vehicle_id || Object.keys(state.fleet)[0];
    document.querySelectorAll('.skel').forEach((el) => el.classList.remove('skel'));
    $('boot').classList.add('gone');
    setTimeout(() => $('boot').remove(), 500);
    addEvent('cyan', 'signal', `Telemetry link established — <b>${Object.keys(state.fleet).length}</b> vehicles`, esc(state.region || ''));
    // latest open alert per vehicle, so the feed isn't empty on arrival
    const seen = new Set();
    (state.active_alerts || []).slice().reverse().forEach((a) => {
      if (seen.has(a.vehicle_id)) return; seen.add(a.vehicle_id);
      addEvent(a.alert_level === 'Critical' ? 'crit' : 'warn', a.door_status === 'Open' ? 'door' : 'alert', `<b>${esc(a.vehicle_id)}</b> ${esc(a.condition)} — ${esc(a.event_class)}`, `F ${fT(a.temp_front)} · M ${fT(a.temp_mid)} · R ${fT(a.temp_rear)} °C`, a.timestamp);
    });
    fillVehicleSelect();
    $('sfRegion').textContent = (state.region || '—').split(',')[0];
    $('esp32Snippet').textContent = esp32Snippet();
    $('toSec').textContent = state.sensor_timeout_sec || 30;
    if (map) { applyTiles(); addHubs(); }
    if (S.autofit) setTimeout(fitAll, 250);
  }

  // ------------------------------------------------------------------ map
  let map = null; let tileLayer = null; let hubLayer = null; let routeGlow = null; let routeLine = null; let routeEndsLayer = null;
  const markers = {};
  const mapWrap = h(`<div style="position:absolute;inset:0">
      <div id="map"></div>
      <div class="map-tools">
        <div class="seg" id="mapFilter"><button data-f="all" class="on">ALL</button><button data-f="safe">SAFE</button><button data-f="alert">ATTENTION</button></div>
        <button class="btn sm" id="fitBtn" title="Frame all vehicles">${ic('target')}Fit</button>
      </div>
      <div class="map-legend"><span><i class="dot"></i>SAFE</span><span><i class="dot warn"></i>WARNING</span><span><i class="dot crit"></i>CRITICAL</span><span><i class="dot" style="background:var(--cyan);box-shadow:0 0 6px var(--cyan)"></i>ESP32</span></div>
    </div>`);

  function initMap() {
    if (map || typeof L === 'undefined') return;
    $('slotCommand').appendChild(mapWrap);
    map = L.map('map', { zoomControl: false, doubleClickZoom: false, attributionControl: true }).setView([11.2, 77.6], 8);
    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    applyTiles();
    hubLayer = L.layerGroup();
    if (S.hubs) hubLayer.addTo(map);
    routeEndsLayer = L.layerGroup().addTo(map);
    $('mapFilter').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      mapFilter = b.dataset.f;
      [...$('mapFilter').children].forEach((x) => x.classList.toggle('on', x === b));
      renderMarkers();
    });
    $('fitBtn').addEventListener('click', fitAll);
  }

  function addHubs() {
    if (!hubLayer || !state) return;
    hubLayer.clearLayers();
    Object.values(state.hubs || {}).forEach((hb) => {
      L.marker([hb.lat, hb.lng], { icon: L.divIcon({ className: '', html: '<div class="hub-pin"></div>', iconSize: [8, 8], iconAnchor: [4, 4] }), keyboard: false })
        .bindTooltip(`${esc(hb.name)} · ${esc(hb.type)}`, { className: 'fg-tip', direction: 'top', offset: [0, -6] }).addTo(hubLayer);
    });
  }

  // Free dark basemap (no key): Esri dark-gray canvas + its place-name labels
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/';
  const cartoLayer = () => L.layerGroup([
    L.tileLayer(`${ESRI}World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, attribution: 'Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors' }),
    L.tileLayer(`${ESRI}World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, opacity: 0.8 }),
  ]);
  function applyTiles() {
    if (!map) return;
    if (tileLayer) map.removeLayer(tileLayer);
    const key = (S.geo || (state && state.geoapify_api_key) || '').trim();
    if (key.length > 10) {
      tileLayer = L.tileLayer(`https://maps.geoapify.com/v1/tile/dark-matter/{z}/{x}/{y}${L.Browser.retina ? '@2x' : ''}.png?apiKey=${encodeURIComponent(key)}`, { maxZoom: 20, attribution: '© OpenStreetMap · Geoapify' });
      tileLayer.once('tileerror', () => { map.removeLayer(tileLayer); tileLayer = cartoLayer().addTo(map); });
    } else tileLayer = cartoLayer();
    tileLayer.addTo(map);
  }

  function fitAll() {
    if (!map) return;
    const pts = fleetList().filter((v) => isNum(v.gps_lat) && isNum(v.gps_lng)).map((v) => [v.gps_lat, v.gps_lng]);
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 11 });
  }

  // smooth marker motion between updates
  const tweens = new Map();
  let tweenRaf = null;
  function moveMarker(m, to) {
    const from = m.getLatLng();
    if (Math.abs(from.lat - to[0]) < 1e-7 && Math.abs(from.lng - to[1]) < 1e-7) return;
    tweens.set(m, { from: [from.lat, from.lng], to, start: performance.now(), dur: Math.min(1400, S.poll * 0.9) });
    if (!tweenRaf) tweenRaf = requestAnimationFrame(stepTweens);
  }
  function stepTweens(now) {
    tweens.forEach((tw, m) => {
      const k = clamp((now - tw.start) / tw.dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      m.setLatLng([tw.from[0] + (tw.to[0] - tw.from[0]) * e, tw.from[1] + (tw.to[1] - tw.from[1]) * e]);
      if (k >= 1) tweens.delete(m);
    });
    tweenRaf = tweens.size ? requestAnimationFrame(stepTweens) : null;
  }

  function renderMarkers() {
    if (!map || !state) return;
    fleetList().forEach((v) => {
      if (!isNum(v.gps_lat) || !isNum(v.gps_lng)) return;
      let m = markers[v.vehicle_id];
      if (!m) {
        m = L.marker([v.gps_lat, v.gps_lng], {
          icon: L.divIcon({ className: '', html: `<div class="vm"><div class="vm-tag"><b>${esc(v.vehicle_id)}</b><span class="vm-t"></span></div><div class="vm-dot"></div></div>`, iconSize: [130, 44], iconAnchor: [65, 33] }),
          riseOnHover: true, title: v.name,
        }).addTo(map);
        m.on('click', () => select(v.vehicle_id));
        m.on('dblclick', () => { window.location.href = '/explorer?v=' + encodeURIComponent(v.vehicle_id); });
        markers[v.vehicle_id] = m;
      } else moveMarker(m, [v.gps_lat, v.gps_lng]);
      const el = m.getElement() && m.getElement().querySelector('.vm');
      if (!el) return;
      const st = vStatus(v);
      const dim = (mapFilter === 'safe' && st !== 'ok') || (mapFilter === 'alert' && st === 'ok');
      cls(el, `vm s-${st}${v.vehicle_id === selected ? ' sel' : ''}${isSensor(v) ? ' sensor' : ''}${dim ? ' dimmed' : ''}`);
      txt(el.querySelector('.vm-t'), `${fT(v.temp_avg)}°`);
      m.setZIndexOffset(v.vehicle_id === selected ? 1000 : st === 'crit' ? 500 : 0);
    });
    renderRoute();
    const list = fleetList();
    txt($('mapMeta'), `${list.length} VEHICLES · ${list.filter(isSensor).length} ESP32 · ${hhmmss(new Date(receivedAt))}`);
  }

  let routeFor = null;
  function renderRoute() {
    const v = state.fleet[selected];
    if (!v || !v.waypoints) return;
    if (routeFor === selected && routeLine) return;
    routeFor = selected;
    if (routeGlow) map.removeLayer(routeGlow);
    if (routeLine) map.removeLayer(routeLine);
    routeEndsLayer.clearLayers();
    routeGlow = L.polyline(v.waypoints, { color: '#00D9FF', weight: 8, opacity: 0.12, interactive: false }).addTo(map);
    routeLine = L.polyline(v.waypoints, { color: '#00D9FF', weight: 2, opacity: 0.9, dashArray: '6 6', interactive: false }).addTo(map);
    const [a, b] = routeEnds(v.route_name);
    const wp = v.waypoints;
    L.circleMarker(wp[0], { radius: 4, color: '#78E8FF', weight: 1.5, fillColor: '#070B14', fillOpacity: 1 }).bindTooltip(`ORIGIN · ${esc(a)}`, { className: 'fg-tip', direction: 'top' }).addTo(routeEndsLayer);
    L.circleMarker(wp[wp.length - 1], { radius: 4, color: '#00D9FF', weight: 1.5, fillColor: '#00D9FF', fillOpacity: 1 }).bindTooltip(`DESTINATION · ${esc(b)}`, { className: 'fg-tip', direction: 'top' }).addTo(routeEndsLayer);
  }

  // ------------------------------------------------------------------ selection
  function select(vid, opts = {}) {
    if (!state || !state.fleet[vid]) return;
    const changed = vid !== selected;
    selected = vid;
    fetch('/api/vehicle/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vehicle_id: vid }) }).catch(() => {});
    if (opts.pan && map) { const v = state.fleet[vid]; map.setView([v.gps_lat, v.gps_lng], Math.max(map.getZoom(), 10), { animate: true }); }
    if (changed) { $('tVehicleSel').value = vid; Object.keys(ranges).forEach((k) => { if (ranges[k] !== 'live') loadHistory(k, true); }); }
    render();
  }

  // ------------------------------------------------------------------ zones component
  const ZONES = [['front', 'FRONT', 'T1 · EVAPORATOR', 'var(--z-front)', '#00D9FF'], ['mid', 'MIDDLE', 'T2 · CARGO CORE', 'var(--z-mid)', '#E6F1FA'], ['rear', 'REAR', 'T3 · DOOR ZONE', 'var(--z-rear)', '#9D8CFF']];
  const gaugePos = (t) => clamp(((t + 30) / 24) * 100, 0, 100); // scale −30 … −6 °C
  function buildZones(el) {
    el.innerHTML = ZONES.map(([k, n, sub, c, hex]) => `
      <div class="zone" data-z="${k}">
        <div class="zh"><span class="zn"><i style="background:${c}"></i>${n}</span><span class="chip" data-f="label">—</span></div>
        <div class="zt"><span data-f="t">—</span><small>°C</small></div>
        <div class="zd"><span>${sub}</span><span data-f="dev">—</span></div>
        <div class="gauge" data-f="gauge"><i data-f="needle"></i></div>
        <div class="gscale"><span>−30</span><span>−24</span><span>−18</span><span>−12</span><span>−6</span></div>
        <svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none"><line data-f="spl" x1="0" x2="100" y1="0" y2="0" stroke="rgba(255,77,94,.55)" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/><polyline data-f="spark" fill="none" stroke="${hex}" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>
        <div class="zf"><span data-f="src">—</span><span data-f="trend">—</span></div>
      </div>`).join('');
    el._built = true;
  }
  function updateZones(el, v, hist) {
    if (!el._built) buildZones(el);
    const lo = gaugePos(S.setpoint - S.band); const hi = gaugePos(S.setpoint);
    [...el.children].forEach((z) => {
      const k = z.dataset.z; const t = v[`temp_${k}`]; const st = zoneStatus(t); const f = F(z);
      cls(z, `zone ${st}`);
      txt(f.t, fT(t));
      txt(f.label, zoneLabel(t)); cls(f.label, `chip ${st}`);
      txt(f.dev, isNum(t) ? `${sgn(t - S.setpoint)} vs SP` : '—');
      f.gauge.style.setProperty('--sp', `${lo}%`); f.gauge.style.setProperty('--sp2', `${hi}%`);
      if (isNum(t)) f.needle.style.left = `calc(${gaugePos(t)}% - 1px)`;
      txt(f.src, isSensor(v) ? '● ESP32 LIVE' : 'SIMULATED FEED');
      f.src.style.color = isSensor(v) ? 'var(--cyan)' : '';
      const series = (hist || []).map((p) => p[`temp_${k}`]).filter(isNum);
      if (series.length > 1) {
        let mn = Math.min(...series, S.setpoint); let mx = Math.max(...series, S.setpoint);
        if (mx - mn < 1) { mn -= 0.5; mx += 0.5; }
        const y = (val) => (28 - ((val - mn) / (mx - mn)) * 26).toFixed(2);
        f.spark.setAttribute('points', series.map((val, i) => `${((i / (series.length - 1)) * 100).toFixed(2)},${y(val)}`).join(' '));
        f.spl.setAttribute('y1', y(S.setpoint)); f.spl.setAttribute('y2', y(S.setpoint));
        const back = series[Math.max(0, series.length - 11)];
        const d = series[series.length - 1] - back;
        txt(f.trend, `${d > 0.05 ? '▲' : d < -0.05 ? '▼' : '■'} ${sgn(d)} / ${Math.round((Math.min(10, series.length - 1) * 1.5))}s`);
        f.trend.style.color = d > 0.3 ? 'var(--warn)' : '';
      }
    });
  }

  // ------------------------------------------------------------------ charts
  const charts = {};
  const RANGES = [['live', 'LIVE'], ['15', '15M'], ['60', '1H'], ['360', '6H'], ['1440', '24H']];
  function initChartDefaults() {
    if (typeof Chart === 'undefined') return false;
    Chart.defaults.color = '#7D8DA6';
    Chart.defaults.font.family = '"JetBrains Mono", monospace';
    Chart.defaults.font.size = 10;
    Chart.defaults.borderColor = 'rgba(120, 232, 255, .07)';
    return true;
  }
  const CHART_OK = initChartDefaults();
  const tooltip = { backgroundColor: '#101827', borderColor: 'rgba(120,232,255,.25)', borderWidth: 1, titleColor: '#E6F1FA', bodyColor: '#B7C6D9', padding: 10, cornerRadius: 2, boxWidth: 8, boxHeight: 2 };

  function tempChart(canvasId) {
    if (!CHART_OK) return null;
    const line = (label, color, extra = {}) => ({ label, data: [], borderColor: color, backgroundColor: color, borderWidth: 1.6, pointRadius: 0, pointHoverRadius: 3, tension: 0.3, ...extra });
    return new Chart($(canvasId), {
      type: 'line',
      data: { labels: [], datasets: [
        line('Front', '#00D9FF'), line('Middle', '#E6F1FA'), line('Rear', '#9D8CFF'),
        line('Setpoint', 'rgba(255,77,94,.8)', { borderDash: [5, 4], borderWidth: 1, tension: 0, pointHoverRadius: 0 }),
        line('Approach', 'rgba(255,181,71,.55)', { borderDash: [2, 4], borderWidth: 1, tension: 0, pointHoverRadius: 0 }),
      ] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 500 },
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { ...tooltip, callbacks: { label: (c) => ` ${c.dataset.label}: ${fT(c.parsed.y)} °C` } } },
        scales: {
          x: { ticks: { maxTicksLimit: 7, maxRotation: 0 }, grid: { display: false } },
          y: { ticks: { callback: (val) => `${val}°`, maxTicksLimit: 6 }, grid: { color: 'rgba(120,232,255,.06)' } },
        },
      },
    });
  }

  function setChartData(c, labels, pts) {
    if (!c) return;
    const vals = [];
    ['temp_front', 'temp_mid', 'temp_rear'].forEach((k, i) => { c.data.datasets[i].data = pts.map((p) => (isNum(p[k]) ? p[k] : null)); vals.push(...c.data.datasets[i].data.filter(isNum)); });
    c.data.datasets[3].data = labels.map(() => S.setpoint);
    c.data.datasets[4].data = labels.map(() => S.setpoint - S.band);
    c.data.labels = labels;
    const lo = Math.min(...vals, S.setpoint - S.band); const hi = Math.max(...vals, S.setpoint);
    c.options.scales.y.suggestedMin = Math.floor(lo - 1);
    c.options.scales.y.suggestedMax = Math.ceil(hi + 1);
    c.update(c._fgDrawn ? 'none' : undefined);
    c._fgDrawn = true;
  }

  function overlay(key, msg) { const o = $(key === 'cc' ? 'ovCC' : 'ovT'); if (!o) return; o.textContent = msg || ''; o.classList.toggle('hide', !msg); }
  function meta(key, msg) { txt($(key === 'cc' ? 'metaCC' : 'metaT'), msg); }

  function drawRange(key) {
    const canvasId = key === 'cc' ? 'chartCC' : 'chartT';
    if (!charts[canvasId]) charts[canvasId] = tempChart(canvasId);
    const c = charts[canvasId];
    if (!c || !state || !selected) return;
    const r = ranges[key];
    if (r === 'live') {
      const pts = (state.fleet_history && state.fleet_history[selected]) || [];
      overlay(key, pts.length ? '' : 'WAITING FOR READINGS');
      setChartData(c, pts.map((p) => p.timestamp), pts);
      meta(key, `LIVE · ${pts.length} READINGS · ${isSensor(state.fleet[selected]) ? 'ESP32' : 'SIMULATED'} · IN-MEMORY WINDOW`);
      return;
    }
    const cached = histCache[`${selected}|${r}`];
    if (!cached || Date.now() - cached.at > 30000) loadHistory(key);
    if (cached) paintHistory(key, cached.data);
  }

  async function loadHistory(key, force = false) {
    const r = ranges[key]; const vid = selected;
    if (r === 'live' || !vid) return;
    const k = `${vid}|${r}`;
    if (histLoading[k]) return;
    if (!force && histCache[k] && Date.now() - histCache[k].at < 30000) return;
    histLoading[k] = true;
    if (!histCache[k]) overlay(key, 'LOADING STORED READINGS…');
    try {
      const res = await fetch(`/api/telemetry/history?vehicle_id=${encodeURIComponent(vid)}&minutes=${r}`, { cache: 'no-store' });
      if (!res.ok) throw 0;
      const data = await res.json();
      if (data.offline) throw 0;
      histCache[k] = { at: Date.now(), data };
      Object.keys(ranges).forEach((kk) => { if (ranges[kk] === r && selected === vid) paintHistory(kk, data); });
    } catch {
      if (ranges[key] === r && !histCache[k]) overlay(key, 'COULD NOT LOAD HISTORY — WILL RETRY');
    } finally { histLoading[k] = false; }
  }

  function paintHistory(key, data) {
    const c = charts[key === 'cc' ? 'chartCC' : 'chartT'];
    if (!c) return;
    const mins = Number(data.minutes);
    const fmt = (t) => {
      if (data.source !== 'supabase') return t;
      const d = new Date(t);
      return isNaN(d) ? t : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(mins <= 15 ? { second: '2-digit' } : {}), hour12: false });
    };
    const pts = data.points || [];
    setChartData(c, pts.map((p) => fmt(p.t)), pts);
    const label = RANGES.find(([v]) => v === String(mins))?.[1] || '';
    if (data.source !== 'supabase') { overlay(key, ''); meta(key, `${label} · SUPABASE UNAVAILABLE — SHOWING IN-MEMORY WINDOW (${pts.length})`); return; }
    overlay(key, pts.length ? '' : `NO STORED READINGS IN THE LAST ${label}`);
    const sensorPts = pts.filter((p) => p.source === 'sensor').length;
    meta(key, `${label} · SUPABASE · ${pts.length}${data.truncated ? ' MOST RECENT' : ''} READINGS${sensorPts ? ` · ${sensorPts} ESP32` : ''}`);
  }

  function buildRangeSegs() {
    document.querySelectorAll('[data-range-for]').forEach((seg) => {
      const key = seg.dataset.rangeFor;
      seg.innerHTML = RANGES.map(([v, l]) => `<button data-r="${v}" class="${v === ranges[key] ? 'on' : ''}">${l}</button>`).join('');
      seg.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        ranges[key] = b.dataset.r;
        [...seg.children].forEach((x) => x.classList.toggle('on', x === b));
        const c = charts[key === 'cc' ? 'chartCC' : 'chartT']; if (c) c._fgDrawn = false;
        if (ranges[key] === 'live') overlay(key, '');
        drawRange(key);
      });
    });
  }

  // ------------------------------------------------------------------ renderers
  function render() {
    if (!state) return;
    renderStats();
    renderBadges();
    checkAlarm();
    if (view === 'command') { renderMarkers(); renderVehiclePanel(); renderRoster(); renderCCTemps(); }
    if (view === 'fleet') { renderMarkers(); renderFleetTable(); }
    if (view === 'temps') renderTemps();
    if (view === 'trips') renderTrips();
    if (view === 'alerts') renderAlerts();
    if (view === 'analytics') renderAnalytics();
    if (view === 'devices') renderDevices();
    if (!$('notifDD').classList.contains('hide')) renderNotifications();
  }

  function renderStats() {
    const list = fleetList(); const s = state.fleet_summary || {};
    const total = list.length;
    const moving = list.filter((v) => v.speed_kmh > 0).length;
    const sensors = list.filter(isSensor).length;
    const crit = s.critical_count ?? list.filter((v) => v.alert_level === 'Critical').length;
    const warn = s.warning_count ?? 0;
    const safe = s.safe_count ?? list.filter((v) => v.alert_level === 'No Alert').length;
    txt($('stTotal'), total); txt($('stTotalSub'), `${s.door_open_count || 0} door open · ${list.reduce((a, v) => a + (v.cargo_load_kg || 0), 0).toLocaleString('en-IN')} kg cargo`);
    $('stActive').innerHTML = `${moving}<small>/ ${total}</small>`; txt($('stActiveSub'), `${total - moving} stationary`);
    $('stSensors').innerHTML = `${sensors}<small>/ ${total}</small>`; txt($('stSensorsSub'), sensors ? `${total - sensors} on simulated feed` : 'No live sensors — all simulated');
    txt($('stCrit'), crit); txt($('stCritSub'), `${warn} warning · ${(state.active_alerts || []).length} open incidents`);
    $('stCritTile').classList.toggle('alert-on', crit > 0);
    $('stSafe').innerHTML = `${safe}<small>/ ${total}</small>`;
    $('stSafeBar').style.width = `${total ? (safe / total) * 100 : 0}%`;
    txt($('stSafeSub'), `${total ? Math.round((safe / total) * 100) : 0}% of fleet at or below ${fT(-18)} °C`);
    txt($('ccSub'), `${state.region || ''} · updated ${hhmmss(new Date(receivedAt))}`);
    txt($('navFleetCnt'), total);
  }

  function groupedAlerts() {
    const by = new Map();
    (state.active_alerts || []).forEach((a) => {
      const g = by.get(a.vehicle_id) || { vehicle_id: a.vehicle_id, latest: a, ids: [], crit: false };
      g.ids.push(a.id); if (a.alert_level === 'Critical') g.crit = true;
      by.set(a.vehicle_id, g);
    });
    return [...by.values()].sort((a, b) => (b.crit - a.crit));
  }

  function renderBadges() {
    const n = groupedAlerts().length;
    [['bellBadge', n], ['bnBadge', n]].forEach(([id, c]) => { txt($(id), c); $(id).classList.toggle('hide', !c); });
    txt($('navAlertCnt'), n); cls($('navAlertCnt'), `cnt${n ? ' crit' : ''}`);
  }

  function checkAlarm() {
    if (!S.audio) return;
    const hot = fleetList().some((v) => vStatus(v) === 'crit');
    if (hot && Date.now() - lastBeep > 4000) { lastBeep = Date.now(); beep(880, 0.22); }
  }
  let audioCtx = null;
  function beep(freq, dur) {
    try {
      audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination); o.frequency.value = freq;
      g.gain.setValueAtTime(0.15, audioCtx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      o.start(); o.stop(audioCtx.currentTime + dur);
    } catch { /* audio unavailable */ }
  }

  let vpFor = null;
  function renderVehiclePanel() {
    const v = state.fleet[selected]; if (!v) return;
    const body = $('vpBody');
    if (vpFor !== selected) {
      vpFor = selected; body._f = null;
      body.innerHTML = `
        <div class="vp-head"><div><div class="vp-id">${esc(v.vehicle_id)}</div><div class="vp-name">${esc(v.name)} · ${esc(v.product)}</div></div><span data-f="st"></span></div>
        <div class="kv">
          <div><div class="k">Avg cargo</div><div class="v" data-f="avg"></div></div>
          <div><div class="k">Gradient ΔT</div><div class="v" data-f="grad"></div></div>
          <div><div class="k">Speed</div><div class="v" data-f="speed"></div></div>
          <div><div class="k">ETA</div><div class="v" data-f="eta"></div></div>
          <div><div class="k">Door</div><div class="v" data-f="door"></div></div>
          <div><div class="k">Humidity</div><div class="v" data-f="hum"></div></div>
          <div><div class="k">Battery</div><div class="v" data-f="bat"></div></div>
          <div><div class="k">GPS</div><div class="v" data-f="gps"></div></div>
        </div>
        <div class="route-line"><div class="rl-top"><span>${esc(v.route_name)}</span><span class="mono" data-f="pct"></span></div><div class="prog"><i data-f="prog"></i></div></div>
        <div class="driver"><span class="avatar">${esc((v.driver || '?').replace(/^[A-Z]\.\s*/, '').charAt(0))}</span><div><div class="dn">${esc(v.driver)}</div><div class="dp">${esc(v.driver_phone)} · ${inr(v.cargo_val_inr)}</div></div><a class="btn sm" href="tel:${esc(String(v.driver_phone || '').replace(/\s+/g, ''))}">${ic('phone')}Call</a></div>
        <div class="vp-actions"><button class="btn sm" data-act="track">${ic('target')}Track</button><button class="btn sm" data-act="temps">${ic('temp')}Zones</button><button class="btn sm pri" data-act="truck">${ic('cube')}Open truck</button><button class="btn sm" data-act="ai">${ic('ai')}Diagnose</button></div>`;
    }
    const f = F(body); const st = vStatus(v);
    f.st.className = `chip ${st}`; txt(f.st, vLabel(v));
    txt(f.avg, `${fT(v.temp_avg)} °C`); f.avg.className = `v c-${zoneStatus(v.temp_avg)}`;
    txt(f.grad, `${sgn(v.thermal_gradient)} °C`); f.grad.className = `v${Math.abs(v.thermal_gradient) > 3 ? ' c-warn' : ''}`;
    txt(f.speed, `${Math.round(v.speed_kmh)} km/h`);
    txt(f.eta, v.eta || '—');
    txt(f.door, v.door_status); f.door.className = `v${v.door_status === 'Open' ? ' c-crit' : ' c-ok'}`;
    txt(f.hum, `${f1(v.humidity)} %`);
    txt(f.bat, `${Math.round(v.battery_percent)} %`); f.bat.className = `v${v.battery_percent < 25 ? ' c-warn' : ''}`;
    txt(f.gps, `${v.gps_lat.toFixed(3)}, ${v.gps_lng.toFixed(3)}`);
    const pct = Math.round(clamp(v.progress || 0, 0, 1) * 100);
    txt(f.pct, `${pct}%`); f.prog.style.width = `${pct}%`;
    $('vpSource').innerHTML = isSensor(v) ? '<span class="chip cyan"><span class="dot pulse" style="background:var(--cyan);box-shadow:0 0 6px var(--cyan)"></span>ESP32 LIVE</span>' : '<span class="chip off">SIMULATED</span>';
  }

  function renderRoster() {
    const list = fleetList().slice().sort((a, b) => ({ crit: 0, warn: 1, ok: 2 }[vStatus(a)] - { crit: 0, warn: 1, ok: 2 }[vStatus(b)]) || a.vehicle_id.localeCompare(b.vehicle_id));
    syncRows($('roster'), list, (v) => v.vehicle_id,
      (v) => h(`<button class="roster-row" data-vid="${esc(v.vehicle_id)}"><span class="dot" data-f="dot"></span><span style="min-width:0"><span class="rid" style="display:block">${esc(v.vehicle_id)}</span><span class="rsub" style="display:block" data-f="sub"></span></span><span data-f="src"></span><span class="rt" data-f="t"></span></button>`),
      (el, v) => {
        const f = F(el); const st = vStatus(v);
        cls(el, `roster-row${v.vehicle_id === selected ? ' on' : ''}`);
        cls(f.dot, `dot ${st}${st === 'crit' ? ' pulse' : ''}`);
        txt(f.sub, `${vLabel(v)} · ${v.driver}`);
        f.src.innerHTML = isSensor(v) ? '<span class="chip cyan">ESP32</span>' : '';
        txt(f.t, `${fT(v.temp_avg)}°`); cls(f.t, `rt c-${zoneStatus(v.temp_avg)}`);
      });
  }

  function renderCCTemps() {
    const v = state.fleet[selected]; if (!v) return;
    txt($('tiVehicle'), v.vehicle_id);
    updateZones($('zonesCC'), v, state.fleet_history && state.fleet_history[selected]);
    drawRange('cc');
  }

  function renderFleetTable() {
    const list = fleetList();
    txt($('fleetMeta'), `${list.length} VEHICLES · ${list.filter((v) => v.speed_kmh > 0).length} MOVING`);
    const cell = (t) => `cell ${zoneStatus(t)}`;
    syncRows($('fleetTable'), list, (v) => v.vehicle_id,
      (v) => h(`<tr><td><div class="id">${esc(v.vehicle_id)}</div><div class="sub">${esc(v.name)}</div></td><td><span data-f="st"></span></td>
        <td><span data-f="f"></span></td><td><span data-f="m"></span></td><td><span data-f="r"></span></td>
        <td class="mono" data-f="spd"></td><td><span data-f="door"></span></td><td><span data-f="src"></span></td><td class="mono sub" data-f="loc"></td>
        <td class="r"><button class="btn sm" data-act="track" data-vid="${esc(v.vehicle_id)}">${ic('target')}Track</button> <button class="btn sm" data-act="temps" data-vid="${esc(v.vehicle_id)}">${ic('temp')}Zones</button></td></tr>`),
      (el, v) => {
        const f = F(el); const st = vStatus(v);
        cls(f.st, `chip ${st}`); txt(f.st, vLabel(v));
        cls(f.f, cell(v.temp_front)); txt(f.f, fT(v.temp_front));
        cls(f.m, cell(v.temp_mid)); txt(f.m, fT(v.temp_mid));
        cls(f.r, cell(v.temp_rear)); txt(f.r, fT(v.temp_rear));
        txt(f.spd, `${Math.round(v.speed_kmh)} km/h`);
        cls(f.door, `chip ${v.door_status === 'Open' ? 'crit' : 'ok'}`); txt(f.door, v.door_status);
        cls(f.src, `chip ${isSensor(v) ? 'cyan' : 'off'}`); txt(f.src, isSensor(v) ? 'ESP32' : 'SIM');
        txt(f.loc, `${v.gps_lat.toFixed(4)}, ${v.gps_lng.toFixed(4)}`);
        el.style.background = v.vehicle_id === selected ? 'rgba(0,217,255,.06)' : '';
      });
  }

  function fillVehicleSelect() {
    const sel = $('tVehicleSel');
    sel.innerHTML = fleetList().map((v) => `<option value="${esc(v.vehicle_id)}">${esc(v.vehicle_id)} · ${esc(v.name)}</option>`).join('');
    sel.value = selected;
  }

  function renderTemps() {
    const v = state.fleet[selected]; if (!v) return;
    if ($('tVehicleSel').value !== selected) $('tVehicleSel').value = selected;
    txt($('tSub'), `${v.name} · ${v.product} · ${v.route_name}`);
    $('tSource').innerHTML = isSensor(v)
      ? `<span class="chip cyan">ESP32 LIVE</span><span>LAST READING ${v.sensor_last_seen ? ago(serverNow() - v.sensor_last_seen).toUpperCase() : '—'}</span>`
      : '<span class="chip off">SIMULATED FEED</span><span>NO SENSOR REPORTING</span>';
    updateZones($('zonesT'), v, state.fleet_history && state.fleet_history[selected]);
    drawRange('t');

    const list = fleetList();
    syncRows($('matrix'), list, (x) => x.vehicle_id,
      (x) => h(`<tr data-vid="${esc(x.vehicle_id)}"><td><span class="dot" data-f="dot"></span> ${esc(x.vehicle_id)}</td><td><span data-f="f"></span></td><td><span data-f="m"></span></td><td><span data-f="r"></span></td><td data-f="g"></td></tr>`),
      (el, x) => {
        const f = F(el);
        cls(el, x.vehicle_id === selected ? 'on' : '');
        cls(f.dot, `dot ${vStatus(x)}`);
        [['f', 'temp_front'], ['m', 'temp_mid'], ['r', 'temp_rear']].forEach(([k, key]) => { cls(f[k], `cell ${zoneStatus(x[key])}`); txt(f[k], fT(x[key])); });
        txt(f.g, sgn(x.thermal_gradient)); f.g.className = Math.abs(x.thermal_gradient) > 3 ? 'c-warn' : '';
      });

    const devs = [];
    list.forEach((x) => {
      ZONES.forEach(([k, n]) => {
        const t = x[`temp_${k}`]; const st = zoneStatus(t);
        if (st !== 'ok') devs.push({ key: `${x.vehicle_id}|${k}`, vid: x.vehicle_id, st, html: `<b>${esc(x.vehicle_id)}</b> ${n} zone ${fT(t)} °C`, sub: `${sgn(t - S.setpoint)} °C vs setpoint · ${zoneLabel(t)}`, sev: t });
      });
      if (Math.abs(x.thermal_gradient) > 3) devs.push({ key: `${x.vehicle_id}|grad`, vid: x.vehicle_id, st: 'warn', html: `<b>${esc(x.vehicle_id)}</b> thermal gradient ${sgn(x.thermal_gradient)} °C`, sub: 'Uneven airflow between front and rear (limit ±3.0 °C)', sev: -100 });
    });
    devs.sort((a, b) => (a.st === b.st ? b.sev - a.sev : a.st === 'crit' ? -1 : 1));
    txt($('devCount'), `${devs.length} ACTIVE`);
    const box = $('devList');
    if (!devs.length) { box.innerHTML = `<div class="empty-state">${ic('check')}All zones within the safe range</div>`; return; }
    syncRows(box, devs, (d) => d.key,
      (d) => h(`<div class="ev" data-vid="${esc(d.vid)}" style="cursor:pointer"><span class="et">${d.key.endsWith('grad') ? 'ΔT' : 'ZONE'}</span><span class="ei">${ic(d.key.endsWith('grad') ? 'gauge' : 'temp')}</span><div><div class="em" data-f="m"></div><div class="es" data-f="s"></div></div></div>`),
      (el, d) => { const f = F(el); cls(el, `ev ${d.st}`); f.m.innerHTML = d.html; txt(f.s, d.sub); });
  }

  function renderTrips() {
    let list = fleetList();
    if (tripFilter === 'moving') list = list.filter((v) => v.speed_kmh > 0);
    if (tripFilter === 'stopped') list = list.filter((v) => !(v.speed_kmh > 0));
    if (tripFilter === 'attention') list = list.filter((v) => vStatus(v) !== 'ok');
    const box = $('trips');
    if (!list.length) { box.innerHTML = `<div class="panel empty-state" style="grid-column:1/-1">${ic('route')}No trips match this filter</div>`; return; }
    syncRows(box, list, (v) => v.vehicle_id,
      (v) => {
        const [a, b] = routeEnds(v.route_name);
        return h(`<div class="panel trip">
          <div class="th"><div><div class="vp-id" style="font-size:15px">${esc(v.vehicle_id)}</div><div class="vp-name">${esc(v.name)} · ${esc(v.product)}</div></div><span data-f="st"></span></div>
          <div class="stops"><div><span class="lbl">ORIGIN</span>${esc(a)}</div><span class="arrow">${ic('move')}</span><div class="to"><span class="lbl">DESTINATION</span>${esc(b)}</div></div>
          <div><div class="prog"><i data-f="prog"></i></div><div class="tm" style="margin-top:7px"><span data-f="pct"></span><span data-f="eta"></span><span data-f="spd"></span></div></div>
          <div class="tz"><div><span>FRONT</span><b data-f="f"></b></div><div><span>MID</span><b data-f="m"></b></div><div><span>REAR</span><b data-f="r"></b></div></div>
          <div class="tm"><span>${esc(v.driver)} · ${esc(v.driver_phone)}</span><span>${(v.cargo_load_kg || 0).toLocaleString('en-IN')} kg · ${inr(v.cargo_val_inr)}</span></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm" data-act="track" data-vid="${esc(v.vehicle_id)}">${ic('target')}Track</button><button class="btn sm" data-act="temps" data-vid="${esc(v.vehicle_id)}">${ic('temp')}Zones</button><a class="btn sm" href="tel:${esc(String(v.driver_phone || '').replace(/\s+/g, ''))}">${ic('phone')}Call</a><span data-f="src" style="margin-left:auto"></span></div>
        </div>`);
      },
      (el, v) => {
        const f = F(el); const st = vStatus(v); const pct = Math.round(clamp(v.progress || 0, 0, 1) * 100);
        cls(f.st, `chip ${st}`); txt(f.st, vLabel(v));
        el.style.borderColor = st === 'crit' ? 'rgba(255,77,94,.4)' : '';
        f.prog.style.width = `${pct}%`; txt(f.pct, `${pct}% COMPLETE`); txt(f.eta, `ETA ${v.eta || '—'}`); txt(f.spd, `${Math.round(v.speed_kmh)} KM/H`);
        [['f', 'temp_front'], ['m', 'temp_mid'], ['r', 'temp_rear']].forEach(([k, key]) => { txt(f[k], `${fT(v[key])}°`); f[k].className = `c-${zoneStatus(v[key])}`; });
        f.src.innerHTML = isSensor(v) ? '<span class="chip cyan">ESP32</span>' : '<span class="chip off">SIM</span>';
      });
  }

  function alertCardHtml(g, compact = false) {
    const a = g.latest;
    return `<div class="${compact ? 'dd-item' : `alert-card${g.crit ? ' crit' : ''}`}">
      ${compact ? `<span class="dot ${g.crit ? 'crit' : 'warn'}" style="margin-top:5px"></span>` : '<span class="stripe"></span>'}
      <div><div class="at"><span class="mono">${esc(a.vehicle_id)}</span><span class="chip ${g.crit ? 'crit' : 'warn'}">${esc(a.condition)}</span>${g.ids.length > 1 ? `<span class="chip">×${g.ids.length}</span>` : ''}</div>
        <div class="ad">${esc(a.event_class)} · ${esc(a.route)}</div>
        <div class="az"><span>F ${fT(a.temp_front)}</span><span>M ${fT(a.temp_mid)}</span><span>R ${fT(a.temp_rear)} °C</span><span>DOOR ${esc(a.door_status)}</span><span class="dim">${esc(a.timestamp)}</span></div></div>
      <div class="aa">${compact ? '' : `<button class="btn sm" data-act="track" data-vid="${esc(a.vehicle_id)}">${ic('target')}Locate</button><button class="btn sm" data-act="ai" data-vid="${esc(a.vehicle_id)}">${ic('ai')}Diagnose</button>`}<button class="btn sm pri" data-act="ack" data-vid="${esc(a.vehicle_id)}">${ic('check')}Ack</button></div>
    </div>`;
  }

  let alertSig = null; let auditSig = null;
  function renderAlerts() {
    const groups = groupedAlerts();
    const sig = groups.map((g) => `${g.vehicle_id}:${g.ids.join(',')}`).join('|');
    txt($('alertMeta'), `${groups.length} VEHICLES · ${(state.active_alerts || []).length} EVENTS`);
    if (sig !== alertSig) {
      alertSig = sig;
      $('alertList').innerHTML = groups.length ? groups.map((g) => alertCardHtml(g)).join('') : `<div class="empty-state">${ic('check')}No open incidents</div>`;
    }
    const audit = state.audit_log || [];
    const aSig = audit.map((a) => a.id).join(',');
    if (aSig !== auditSig) {
      auditSig = aSig;
      $('auditList').innerHTML = audit.length ? audit.map((a) => `<div class="ev ok"><span class="et">${esc(a.ack_time)}</span><span class="ei">${ic('check')}</span><div><div class="em"><b>${esc(a.vehicle_id)}</b> ${esc(a.condition)}</div><div class="es">${esc(a.responder)} — ${esc(a.action_taken)}</div></div></div>`).join('') : `<div class="empty-state">${ic('check')}Nothing acknowledged yet</div>`;
    }
  }

  let notifSig = null;
  function renderNotifications() {
    const groups = groupedAlerts();
    txt($('notifCount'), `${groups.length}`);
    const sig = groups.map((g) => `${g.vehicle_id}:${g.ids.length}`).join('|');
    if (sig === notifSig) return;
    notifSig = sig;
    $('notifList').innerHTML = groups.length ? groups.map((g) => alertCardHtml(g, true)).join('') : `<div class="empty-state">${ic('check')}All clear</div>`;
  }

  async function ackVehicle(vid) {
    const ids = (state.active_alerts || []).filter((a) => a.vehicle_id === vid).map((a) => a.id);
    if (!ids.length) return;
    let ok = 0;
    for (const id of ids) {
      try {
        const r = await fetch('/api/alerts/acknowledge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alert_id: id, operator_name: USER.name, action_note: 'Acknowledged from command centre' }) });
        if (r.ok) ok++;
      } catch { /* counted below */ }
    }
    if (ok) { toast(`Acknowledged ${ok} alert${ok > 1 ? 's' : ''} for <b class="mono">${esc(vid)}</b>`, 'ok'); addEvent('ok', 'check', `<b>${esc(vid)}</b> incident acknowledged by ${esc(USER.name)}`); }
    else toast('Could not acknowledge — check the connection', 'crit');
    alertSig = null; notifSig = null;
    poll();
  }

  // analytics
  const PALETTE = ['#00D9FF', '#9D8CFF', '#2EF2A0', '#FFB547', '#FF7AB6', '#5B8CFF', '#E6F1FA', '#78E8FF'];
  function renderAnalytics() {
    const list = fleetList(); const hist = state.fleet_history || {};
    const total = list.reduce((a, v) => a + (v.cargo_val_inr || 0), 0);
    const atRisk = list.filter((v) => vStatus(v) !== 'ok').reduce((a, v) => a + (v.cargo_val_inr || 0), 0);
    const avg = list.length ? list.reduce((a, v) => a + v.temp_avg, 0) / list.length : NaN;
    let n = 0; let good = 0;
    const perV = list.map((v) => {
      const pts = hist[v.vehicle_id] || [];
      const g = pts.filter((p) => Math.max(p.temp_front, p.temp_mid, p.temp_rear) <= S.setpoint).length;
      n += pts.length; good += g;
      return { v, pct: pts.length ? (g / pts.length) * 100 : 0, n: pts.length };
    });
    const comp = n ? (good / n) * 100 : 0;
    const kpis = [
      ['Cargo in transit', inr(total), `${list.reduce((a, v) => a + (v.cargo_load_kg || 0), 0).toLocaleString('en-IN')} kg across ${list.length} lorries`, ''],
      ['Value at risk', inr(atRisk), `${list.filter((v) => vStatus(v) !== 'ok').length} lorries in warning or critical`, atRisk ? 'c-crit' : 'c-ok'],
      ['Fleet avg cargo temp', `${fT(avg)} °C`, `Setpoint ${fT(S.setpoint)} °C`, `c-${zoneStatus(avg)}`],
      ['Compliance', `${comp.toFixed(1)}%`, `${good} of ${n} readings with every zone ≤ setpoint`, comp >= 95 ? 'c-ok' : comp >= 80 ? 'c-warn' : 'c-crit'],
    ];
    const k = $('kpis');
    if (!k.children.length) k.innerHTML = kpis.map(() => '<div class="panel kpi"><div class="kl"></div><div class="kv2"></div><div class="ks"></div></div>').join('');
    [...k.children].forEach((el, i) => { const [l, val, s, c] = kpis[i]; txt(el.querySelector('.kl'), l); txt(el.querySelector('.kv2'), val); el.querySelector('.kv2').className = `kv2 ${c}`; txt(el.querySelector('.ks'), s); });

    syncRows($('complianceBars'), perV, (x) => x.v.vehicle_id,
      (x) => h(`<div class="bar-row"><span>${esc(x.v.vehicle_id)}</span><div class="track"><i></i></div><span class="r" style="text-align:right"></span></div>`),
      (el, x) => { const i = el.querySelector('i'); i.style.width = `${x.pct}%`; i.className = x.pct >= 95 ? '' : x.pct >= 80 ? 'warn' : 'crit'; txt(el.lastElementChild, `${x.pct.toFixed(0)}%`); });
    const maxVal = Math.max(...list.map((v) => v.cargo_val_inr || 0), 1);
    syncRows($('exposureBars'), list.slice().sort((a, b) => b.cargo_val_inr - a.cargo_val_inr), (v) => v.vehicle_id,
      (v) => h(`<div class="bar-row"><span>${esc(v.vehicle_id)}</span><div class="track"><i></i></div><span style="text-align:right"></span></div>`),
      (el, v) => { const i = el.querySelector('i'); const st = vStatus(v); i.style.width = `${(v.cargo_val_inr / maxVal) * 100}%`; i.className = st === 'ok' ? '' : st; txt(el.lastElementChild, inr(v.cargo_val_inr).replace('₹', '₹ ')); });

    if (!CHART_OK) return;
    const ids = list.map((v) => v.vehicle_id);
    if (!charts.zones) {
      charts.zones = new Chart($('chartZones'), {
        type: 'bar',
        data: { labels: [], datasets: [
          { label: 'Front', data: [], backgroundColor: 'rgba(0,217,255,.75)', borderRadius: 1, barPercentage: 0.8, categoryPercentage: 0.7 },
          { label: 'Middle', data: [], backgroundColor: 'rgba(230,241,250,.7)', borderRadius: 1, barPercentage: 0.8, categoryPercentage: 0.7 },
          { label: 'Rear', data: [], backgroundColor: 'rgba(157,140,255,.75)', borderRadius: 1, barPercentage: 0.8, categoryPercentage: 0.7 },
          { type: 'line', label: 'Setpoint', data: [], borderColor: 'rgba(255,77,94,.8)', borderDash: [5, 4], borderWidth: 1, pointRadius: 0 },
        ] },
        options: { responsive: true, maintainAspectRatio: false, animation: { duration: 400 }, interaction: { mode: 'index', intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, boxHeight: 2 } }, tooltip: { ...tooltip, callbacks: { label: (c) => ` ${c.dataset.label}: ${fT(c.parsed.y)} °C` } } },
          scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, callback(v) { return this.getLabelForValue(v).slice(-6); } } }, y: { reverse: true, ticks: { callback: (v) => `${v}°` }, grid: { color: 'rgba(120,232,255,.06)' } } } },
      });
    }
    const cz = charts.zones;
    cz.data.labels = ids;
    cz.data.datasets[0].data = list.map((v) => v.temp_front);
    cz.data.datasets[1].data = list.map((v) => v.temp_mid);
    cz.data.datasets[2].data = list.map((v) => v.temp_rear);
    cz.data.datasets[3].data = ids.map(() => S.setpoint);
    cz.update('none');

    if (!charts.trend) {
      charts.trend = new Chart($('chartTrend'), {
        type: 'line', data: { labels: [], datasets: [] },
        options: { responsive: true, maintainAspectRatio: false, animation: { duration: 400 }, interaction: { mode: 'nearest', intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, boxHeight: 2 } }, tooltip: { ...tooltip, callbacks: { label: (c) => ` ${c.dataset.label}: ${fT(c.parsed.y)} °C` } } },
          scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { ticks: { callback: (v) => `${v}°` }, grid: { color: 'rgba(120,232,255,.06)' } } } },
      });
    }
    const ct = charts.trend;
    const longest = ids.reduce((a, id) => ((hist[id] || []).length > a.length ? hist[id] : a), []);
    ct.data.labels = longest.map((p) => p.timestamp);
    const sets = ids.map((id, i) => ({ label: id, data: (hist[id] || []).map((p) => p.temp_avg), borderColor: PALETTE[i % PALETTE.length], backgroundColor: PALETTE[i % PALETTE.length], borderWidth: 1.4, pointRadius: 0, tension: 0.3 }));
    sets.push({ label: 'Setpoint', data: longest.map(() => S.setpoint), borderColor: 'rgba(255,77,94,.8)', borderDash: [5, 4], borderWidth: 1, pointRadius: 0 });
    if (ct.data.datasets.length !== sets.length) ct.data.datasets = sets;
    else sets.forEach((s, i) => { ct.data.datasets[i].data = s.data; ct.data.datasets[i].label = s.label; });
    ct.update('none');
  }

  // devices
  function renderDb() {
    const d = dbStatus; if (!d) return;
    txt($('sfDb'), d.connected ? 'ONLINE' : d.configured ? 'ERROR' : 'OFF');
    $('dbChip').innerHTML = d.connected ? '<span class="chip ok">CONNECTED</span>' : d.configured ? '<span class="chip crit">NOT CONNECTED</span>' : '<span class="chip off">NOT CONFIGURED</span>';
    if (view !== 'devices') return;
    $('dbPanel').innerHTML = `
      <div class="kv" style="margin-top:0">
        <div><div class="k">Rows saved</div><div class="v">${Number(d.saved_rows || 0).toLocaleString('en-IN')}</div></div>
        <div><div class="k">Failed</div><div class="v ${d.failed_rows ? 'c-warn' : ''}">${Number(d.failed_rows || 0).toLocaleString('en-IN')}</div></div>
        <div><div class="k">Write queue</div><div class="v">${Number(d.queued || 0)}</div></div>
        <div><div class="k">SDK</div><div class="v">${d.sdk_installed ? 'INSTALLED' : 'MISSING'}</div></div>
      </div>
      <div class="muted" style="font-size:11.5px;margin-top:10px">Counts since the server last started. Tables: vehicles · telemetry_logs · alerts.</div>
      ${d.error ? `<div class="banner crit" style="margin:10px 0 0;font-size:11.5px">${ic('alert')}<span>${esc(d.error)}</span></div>` : ''}`;
  }

  function esp32Snippet() {
    const id = 'FG-SENSOR-01'; // any ID; choose it for a truck in the FrostGuard console
    return `POST ${location.origin}/api/telemetry
Content-Type: application/json

{
  "sensor_id": "${id}",
  "temp_front": -19.2,
  "temp_mid":   -18.6,
  "temp_rear":  -20.1,
  "humidity": 72.5,
  "door_status": "Closed",
  "gps_lat": 11.341, "gps_lng": 77.717
}`;
  }

  function renderDevices() {
    renderDb();
    const list = fleetList(); const now = serverNow();
    const sensors = list.filter(isSensor);
    txt($('devMeta'), `${list.length} DEVICES · ${sensors.length} LIVE`);
    $('feedPanel').innerHTML = `
      <div class="kv" style="margin-top:0">
        <div><div class="k">ESP32 live</div><div class="v c-cyan">${sensors.length}</div></div>
        <div><div class="k">Simulated</div><div class="v">${list.length - sensors.length}</div></div>
      </div>
      <div style="margin-top:10px">${sensors.length ? sensors.map((v) => `<div class="toggle-row" style="padding:8px 0"><span class="mono">${esc(v.vehicle_id)}</span><span class="chip cyan">${v.sensor_last_seen ? esc(ago(now - v.sensor_last_seen)) : 'LIVE'}</span></div>`).join('') : '<div class="muted" style="font-size:12px">No ESP32 has reported in the last ' + (state.sensor_timeout_sec || 30) + ' s. Lorries show simulated readings until a sensor posts.</div>'}</div>`;
    syncRows($('deviceTable'), list, (v) => v.vehicle_id,
      (v) => h(`<tr><td><div class="id">${esc(v.vehicle_id)}</div><div class="sub">${esc(v.name)}</div></td><td><span data-f="src"></span></td><td class="mono" data-f="seen"></td><td class="mono" data-f="probes"></td><td class="mono" data-f="hum"></td><td data-f="bat"></td><td><span data-f="door"></span></td><td class="mono sub" data-f="gps"></td></tr>`),
      (el, v) => {
        const f = F(el);
        cls(f.src, `chip ${isSensor(v) ? 'cyan' : 'off'}`); txt(f.src, isSensor(v) ? 'ESP32 LIVE' : 'SIMULATED');
        txt(f.seen, isSensor(v) && v.sensor_last_seen ? ago(now - v.sensor_last_seen) : v.sensor_last_seen ? `offline · ${ago(now - v.sensor_last_seen)}` : 'never');
        txt(f.probes, `${fT(v.temp_front)} / ${fT(v.temp_mid)} / ${fT(v.temp_rear)}`);
        txt(f.hum, `${f1(v.humidity)} %`);
        f.bat.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><div class="prog" style="width:60px;margin:0"><i style="width:${clamp(v.battery_percent, 0, 100)}%"></i></div><span class="mono">${Math.round(v.battery_percent)}%</span></div>`;
        cls(f.door, `chip ${v.door_status === 'Open' ? 'crit' : 'ok'}`); txt(f.door, v.door_status);
        txt(f.gps, `${v.gps_lat.toFixed(4)}, ${v.gps_lng.toFixed(4)}`);
      });
  }

  // ------------------------------------------------------------------ AI
  async function diagnose(vid) {
    const id = vid || selected;
    $('aiModal').classList.remove('hide');
    txt($('aiVid'), id);
    $('aiBody').innerHTML = '<div class="skel" style="height:14px;width:70%;margin-bottom:10px"></div><div class="skel" style="height:14px;margin-bottom:10px"></div><div class="skel" style="height:14px;width:85%"></div><div class="muted mono" style="font-size:10.5px;margin-top:14px;letter-spacing:1.5px">ANALYSING LIVE TELEMETRY…</div>';
    try {
      const r = await fetch('/api/ai/diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vehicle_id: id }) });
      if (!r.ok) throw 0;
      const d = await r.json();
      $('aiBody').innerHTML = `<div class="chip cyan" style="margin-bottom:12px">GENERATED ${esc(d.generated_at)}</div><div>${esc(d.advisory || 'No advisory returned.')}</div>`;
    } catch {
      $('aiBody').innerHTML = `<div class="banner crit" style="margin:0">${ic('alert')}<span>The diagnostic service didn't respond. Try again in a moment.</span></div>`;
    }
  }

  // ------------------------------------------------------------------ navigation
  const VIEWS = ['command', 'fleet', 'temps', 'trips', 'alerts', 'analytics', 'devices', 'settings'];
  const ALIAS = { map: 'fleet', shipments: 'trips', temperature: 'temps', dashboard: 'command' };
  function go(v) { if (location.hash !== `#${v}`) location.hash = v; else showView(v); }
  function showView(v) {
    v = ALIAS[v] || v;
    if (!VIEWS.includes(v)) v = 'command';
    view = v;
    document.querySelectorAll('.view').forEach((s) => s.classList.toggle('on', s.dataset.view === v));
    document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.view === v));
    document.querySelectorAll('.bottomnav [data-go]').forEach((b) => b.classList.toggle('on', b.dataset.go === v));
    $('bnMore').classList.toggle('on', !['command', 'fleet', 'temps', 'alerts'].includes(v));
    closeSidebar(); closeDropdowns();
    $('main').scrollTop = 0;
    if ((v === 'command' || v === 'fleet') && map) {
      const slot = $(v === 'command' ? 'slotCommand' : 'slotFleet');
      if (mapWrap.parentNode !== slot) slot.appendChild(mapWrap);
      setTimeout(() => map.invalidateSize(), 60);
    }
    if (v === 'settings') loadSettingsForm();
    if (v === 'devices') renderDb();
    render();
  }

  function openSidebar() { $('sidebar').classList.add('open'); $('scrim').classList.add('on'); }
  function closeSidebar() { $('sidebar').classList.remove('open'); $('scrim').classList.remove('on'); }
  function closeDropdowns() { ['notifDD', 'profileDD'].forEach((id) => $(id).classList.add('hide')); $('searchResults').classList.add('hide'); }
  function toggleDD(id) { const el = $(id); const open = el.classList.contains('hide'); closeDropdowns(); if (open) { el.classList.remove('hide'); if (id === 'notifDD') { notifSig = null; renderNotifications(); } } }

  // ------------------------------------------------------------------ search
  let searchIdx = 0;
  function searchMatches(q) {
    q = q.trim().toLowerCase(); if (!q) return [];
    return fleetList().filter((v) => [v.vehicle_id, v.name, v.driver, v.route_name, v.product].some((s) => String(s || '').toLowerCase().includes(q)));
  }
  function renderSearch() {
    const q = $('globalSearch').value; const box = $('searchResults');
    if (!q.trim()) { box.classList.add('hide'); return; }
    const m = searchMatches(q);
    searchIdx = clamp(searchIdx, 0, Math.max(0, m.length - 1));
    box.innerHTML = m.length ? m.map((v, i) => `<button data-vid="${esc(v.vehicle_id)}" class="${i === searchIdx ? 'on' : ''}" role="option"><span class="dot ${vStatus(v)}"></span><span style="min-width:0"><span class="sr-id">${esc(v.vehicle_id)}</span> <span class="sr-sub">${esc(v.name)} · ${esc(v.driver)}</span></span><span class="mono c-${zoneStatus(v.temp_avg)}">${fT(v.temp_avg)}°</span></button>`).join('') : `<div class="empty">No vehicle matches “${esc(q)}”</div>`;
    box.classList.remove('hide');
  }
  function pickSearch(vid) { $('globalSearch').value = ''; $('searchResults').classList.add('hide'); $('globalSearch').blur(); if (!['command', 'fleet'].includes(view)) go('command'); setTimeout(() => select(vid, { pan: true }), 80); }

  // ------------------------------------------------------------------ settings form
  function loadSettingsForm() {
    $('setSetpoint').value = S.setpoint; $('setBand').value = S.band; $('setCritical').value = S.critical;
    $('setAutofit').checked = S.autofit; $('setHubs').checked = S.hubs; $('setAudio').checked = S.audio; $('setGeo').value = S.geo;
    [...$('setPoll').children].forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === S.poll));
    $('sessName').textContent = `${USER.name} · ${USER.role}`;
  }
  function bindSettings() {
    const num = (id, key) => $(id).addEventListener('change', () => {
      const v = parseFloat($(id).value);
      if (!isFinite(v)) { $(id).value = S[key]; return; }
      S[key] = key === 'band' ? Math.max(0, v) : v; saveSettings(); render(); toast('Threshold saved', 'ok');
    });
    num('setSetpoint', 'setpoint'); num('setBand', 'band'); num('setCritical', 'critical');
    $('setPoll').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      S.poll = Number(b.dataset.v); saveSettings(); loadSettingsForm(); txt($('sfPoll'), `${S.poll / 1000}s`); poll();
    });
    $('setAutofit').addEventListener('change', (e) => { S.autofit = e.target.checked; saveSettings(); });
    $('setHubs').addEventListener('change', (e) => { S.hubs = e.target.checked; saveSettings(); if (map && hubLayer) { if (S.hubs) hubLayer.addTo(map); else map.removeLayer(hubLayer); } });
    $('setAudio').addEventListener('change', (e) => { S.audio = e.target.checked; saveSettings(); if (S.audio) beep(520, 0.12); });
    $('saveGeo').addEventListener('click', () => {
      const k = $('setGeo').value.trim(); S.geo = k.length > 10 ? k : ''; saveSettings();
      localStorage.removeItem('geoapify_api_key'); applyTiles(); toast(S.geo ? 'Geoapify basemap applied' : 'Using the free dark basemap', 'ok');
    });
  }

  // ------------------------------------------------------------------ PWA
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });
  window.addEventListener('appinstalled', () => { installPrompt = null; toast('FrostGuard installed', 'ok'); });
  function install() {
    if (installPrompt) { installPrompt.prompt(); installPrompt.userChoice.finally(() => { installPrompt = null; }); }
    else toast('To install: iOS → Share → Add to Home Screen. Android/desktop Chrome → menu → Install app.');
  }
  function clearCache() {
    const done = () => location.reload();
    if ('caches' in window) caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).then(done, done);
    else done();
  }

  // ------------------------------------------------------------------ clock
  function tick() {
    const d = new Date();
    txt($('clockTime'), hhmmss(d));
    txt($('clockDate'), d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase());
    if (receivedAt) txt($('sysAge'), `· ${ago((Date.now() - receivedAt) / 1000).toUpperCase()}`);
  }

  // ------------------------------------------------------------------ wiring
  function bind() {
    // user
    const av = USER.avatar || USER.name.charAt(0);
    ['userAvatar', 'ddAvatar'].forEach((id) => { $(id).textContent = av; });
    ['userName', 'ddName'].forEach((id) => { $(id).textContent = USER.name; });
    ['userRole', 'ddRole'].forEach((id) => { $(id).textContent = USER.role; });
    $('logoutLink').addEventListener('click', () => localStorage.removeItem('frostguard_auth'));

    // global action delegation
    document.addEventListener('click', (e) => {
      const goEl = e.target.closest('[data-go]');
      if (goEl) { e.preventDefault(); go(goEl.dataset.go); return; }
      const act = e.target.closest('[data-act]');
      if (act) {
        const vid = act.dataset.vid || selected;
        const a = act.dataset.act;
        if (a === 'track') { if (!['command', 'fleet'].includes(view)) go('command'); setTimeout(() => select(vid, { pan: true }), 80); }
        else if (a === 'temps') { select(vid); go('temps'); }
        else if (a === 'truck') { window.location.href = '/explorer?v=' + encodeURIComponent(vid); }
        else if (a === 'ai') diagnose(vid);
        else if (a === 'ack') { act.disabled = true; ackVehicle(vid); }
        return;
      }
      const row = e.target.closest('.roster-row, #matrix tr, #devList .ev');
      if (row && row.dataset.vid) { select(row.dataset.vid, { pan: view === 'command' }); return; }
      const sr = e.target.closest('#searchResults button');
      if (sr) { pickSearch(sr.dataset.vid); return; }
      const close = e.target.closest('[data-close]');
      if (close) { $(close.dataset.close).classList.add('hide'); return; }
      if (e.target.id === 'aiModal') { $('aiModal').classList.add('hide'); return; }
      if (!e.target.closest('.dropdown, #bellBtn, #profileBtn, #searchBox')) closeDropdowns();
    });

    $('bellBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleDD('notifDD'); });
    $('profileBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleDD('profileDD'); });
    $('bnMore').addEventListener('click', openSidebar);
    $('menuBtn').addEventListener('click', openSidebar);
    $('scrim').addEventListener('click', closeSidebar);
    $('installBtn').addEventListener('click', install);
    $('installBtn2').addEventListener('click', install);
    $('clearCache').addEventListener('click', clearCache);
    $('tVehicleSel').addEventListener('change', (e) => select(e.target.value));
    $('tripFilter').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      tripFilter = b.dataset.f; [...$('tripFilter').children].forEach((x) => x.classList.toggle('on', x === b)); renderTrips();
    });

    const si = $('globalSearch');
    si.addEventListener('input', () => { searchIdx = 0; renderSearch(); });
    si.addEventListener('focus', renderSearch);
    si.addEventListener('keydown', (e) => {
      const m = searchMatches(si.value);
      if (e.key === 'ArrowDown') { e.preventDefault(); searchIdx = Math.min(searchIdx + 1, m.length - 1); renderSearch(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); searchIdx = Math.max(searchIdx - 1, 0); renderSearch(); }
      else if (e.key === 'Enter' && m[searchIdx]) { e.preventDefault(); pickSearch(m[searchIdx].vehicle_id); }
      else if (e.key === 'Escape') { si.value = ''; renderSearch(); si.blur(); }
    });
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (e.key === '/' && !typing) { e.preventDefault(); si.focus(); }
      if (e.key === 'Escape') { closeDropdowns(); closeSidebar(); $('aiModal').classList.add('hide'); }
    });

    window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
    window.addEventListener('online', () => poll());
    window.addEventListener('offline', () => setStream('offline'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    bindSettings();
    buildRangeSegs();
  }

  // ------------------------------------------------------------------ boot
  function boot() {
    bind();
    feedEmpty();
    txt($('sfPoll'), `${S.poll / 1000}s`);
    initMap();
    showView(location.hash.slice(1) || 'command');
    tick(); setInterval(tick, 1000);
    poll();
    pollDb();
    setTimeout(() => { if (!state) { $('boot').classList.add('gone'); setStream(failCount ? 'down' : 'retry'); } }, 8000);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .then(() => { txt($('swState'), 'OFFLINE SHELL ACTIVE'); })
        .catch(() => { txt($('swState'), 'SERVICE WORKER UNAVAILABLE'); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
