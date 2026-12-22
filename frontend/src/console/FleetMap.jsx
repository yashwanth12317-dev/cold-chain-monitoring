import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { levelOf, fmtT, sensorState } from '../lib/fleet.js';

// Full-bleed live map. Light vector-style basemap (Geoapify if a key is set, otherwise CARTO Positron),
// optional satellite. Trucks glide between updates.
const TILES = {
  light: (key) => key
    ? { url: `https://maps.geoapify.com/v1/tile/positron/{z}/{x}/{y}{r}.png?apiKey=${encodeURIComponent(key)}`, attr: '© OpenStreetMap contributors · © Geoapify' }
    : { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', attr: 'Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors', max: 16 },
  satellite: () => ({ url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attr: 'Imagery © Esri, Maxar, Earthstar Geographics' }),
};

function pinHtml(v, selected) {
  const lv = levelOf(v);
  return `<div class="fm-pin ${lv} ${selected ? 'sel' : ''}">
    <span class="fm-dot"></span>
    <span class="fm-plate">${v.vehicle_id}</span>
    <span class="fm-temp">${v.temp_avg == null ? sensorState(v)?.chip || '—' : fmtT(v.temp_avg)}</span>
  </div>`;
}

export default function FleetMap({ fleet, hubs, selected, onSelect, onBackground, geoKey, layer = 'light', padding = [96, 40, 40, 40] }) {
  const el = useRef(null), map = useRef(null), tiles = useRef(null), marks = useRef({}), routes = useRef({}), fitted = useRef(false);
  const sel = useRef(selected); sel.current = selected;
  const cb = useRef({}); cb.current = { onSelect, onBackground };

  useEffect(() => {
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, preferCanvas: false, zoomSnap: 0.25, worldCopyJump: false });
    m.setView([11.0, 77.7], 8);
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    m.on('click', () => cb.current.onBackground?.());
    let zt; m.on('zoomstart movestart', () => { clearTimeout(zt); el.current?.classList.add('fm-zooming'); });
    m.on('zoomend moveend', () => { clearTimeout(zt); zt = setTimeout(() => el.current?.classList.remove('fm-zooming'), 80); });
    map.current = m;
    // Leaving the map in the middle of a zoom: tell Leaflet to skip the end of that animation.
    return () => { m.stop(); m._animatingZoom = false; m.remove(); map.current = null; marks.current = {}; routes.current = {}; fitted.current = false; };
  }, []);

  useEffect(() => {
    const m = map.current; if (!m) return;
    if (tiles.current) m.removeLayer(tiles.current);
    const t = TILES[layer](geoKey);
    tiles.current = L.tileLayer(t.url, { maxZoom: 19, maxNativeZoom: t.max || 19, detectRetina: true, attribution: t.attr, subdomains: 'abcd' }).addTo(m);
    el.current.dataset.layer = layer;
  }, [layer, geoKey]);

  useEffect(() => {
    const m = map.current; if (!m || !hubs) return;
    Object.values(hubs).forEach((h) => {
      const k = 'hub:' + h.name; if (routes.current[k]) return;
      routes.current[k] = L.marker([h.lat, h.lng], { icon: L.divIcon({ className: '', html: `<div class="fm-hub"><i></i><span>${h.city}</span></div>`, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(m);
    });
  }, [hubs]);

  useEffect(() => {
    const m = map.current; if (!m || !fleet) return;
    const ids = Object.keys(fleet);
    // drop trucks that were removed since the last update
    Object.keys(marks.current).filter((id) => !fleet[id]).forEach((id) => {
      marks.current[id].remove(); delete marks.current[id];
      const r = routes.current[id]; if (r) { r.halo.remove(); r.line.remove(); delete routes.current[id]; }
    });
    ids.forEach((id) => {
      const v = fleet[id];
      const isSel = id === selected;
      if (Array.isArray(v.waypoints) && v.waypoints.length > 1) {
        let r = routes.current[id];
        if (!r) {
          r = { halo: L.polyline(v.waypoints, { color: '#fff', weight: 7, opacity: 0.9, interactive: false }).addTo(m), line: L.polyline(v.waypoints, { color: '#1D1D1F', weight: 3, opacity: 0.35, interactive: false }).addTo(m) };
          routes.current[id] = r;
        }
        const path = JSON.stringify(v.waypoints);
        if (r.path !== path) { r.path = path; r.halo.setLatLngs(v.waypoints); r.line.setLatLngs(v.waypoints); } // route was edited
        r.line.setStyle(isSel ? { color: '#111111', opacity: 1, weight: 4, dashArray: null } : { color: '#111111', opacity: selected ? 0.14 : 0.32, weight: 3, dashArray: '2 7' });
        r.halo.setStyle(isSel ? { color: '#FFD21F', opacity: 1, weight: 11 } : { color: '#fff', opacity: selected ? 0.3 : 0.8, weight: 7 });
        if (isSel) { r.halo.bringToFront(); r.line.bringToFront(); }
      }
      let mk = marks.current[id];
      if (v.gps_lat == null) { mk?.remove(); delete marks.current[id]; return; } // on the road without GPS: nobody knows where it is
      const ll = [v.gps_lat, v.gps_lng];
      const icon = L.divIcon({ className: 'fm-icon', html: pinHtml(v, isSel), iconSize: [0, 0] });
      if (!mk) {
        mk = L.marker(ll, { icon, riseOnHover: true, keyboard: true, title: `${id} ${v.name}` }).addTo(m);
        mk.on('click', (e) => { L.DomEvent.stopPropagation(e); cb.current.onSelect?.(id, e.containerPoint && { x: e.containerPoint.x, y: e.containerPoint.y }); });
        marks.current[id] = mk;
      } else {
        mk.setLatLng(ll); mk.setIcon(icon);
      }
      mk.setZIndexOffset(isSel ? 1000 : levelOf(v) === 'crit' ? 500 : levelOf(v) === 'warn' ? 300 : 0);
    });
    if (!fitted.current && (ids.length || Object.keys(hubs || {}).length)) {
      fitted.current = true;
      const b = L.latLngBounds(ids.filter((id) => fleet[id].gps_lat != null).map((id) => [fleet[id].gps_lat, fleet[id].gps_lng]));
      Object.values(hubs || {}).forEach((h) => b.extend([h.lat, h.lng]));
      const pad = window.innerWidth < 900 ? [150, 24, 60, 24] : padding;
      m.fitBounds(b, { paddingTopLeft: [pad[3], pad[0]], paddingBottomRight: [pad[1], pad[2]], maxZoom: 9 });
    }
  }, [fleet, selected, hubs]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current; if (!m || !selected || fleet?.[selected]?.gps_lat == null) return;
    const v = fleet[selected];
    m.flyTo([v.gps_lat, v.gps_lng], Math.max(m.getZoom(), 10), { duration: 1.1, easeLinearity: 0.2 });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="fm" ref={el} role="application" aria-label="Live fleet map" />;
}
