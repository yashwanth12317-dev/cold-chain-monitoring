import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { deg, levelOf, warmest } from './facts.js';
import { Choice } from './ui.jsx';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const TILES = {
  map: (key) => (key ? { url: `https://maps.geoapify.com/v1/tile/positron/{z}/{x}/{y}{r}.png?apiKey=${encodeURIComponent(key)}`, by: '© OpenStreetMap contributors, © Geoapify', max: 19 }
    : { url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, by: 'Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors', max: 16 }),
  satellite: () => ({ url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, by: 'Imagery © Esri, Maxar, Earthstar Geographics', max: 19 }),
};
const css = (name) => getComputedStyle(document.querySelector('.ops')).getPropertyValue(name).trim();

// Trucks on a 2D map. `focus` = { id } moves the map to that truck and shows its route.
export default function MapView({ fleet, hubs, geoKey, focus, onOpen }) {
  const el = useRef(null), map = useRef(null), marks = useRef({}), route = useRef(null), fitted = useRef(false), tiles = useRef(null);
  const open = useRef(onOpen); open.current = onOpen;
  const [layer, setLayer] = useState('map');
  const [noTiles, setNoTiles] = useState(false);

  useEffect(() => {
    const m = L.map(el.current, { zoomSnap: 0.5, scrollWheelZoom: false }).setView([11, 77.7], 8);
    m.attributionControl.setPrefix('Leaflet');
    map.current = m;
    return () => { m.remove(); map.current = null; marks.current = {}; route.current = null; fitted.current = false; };
  }, []);

  useEffect(() => {
    const t = TILES[layer](geoKey);
    setNoTiles(false);
    const l = L.tileLayer(t.url, { maxZoom: 19, maxNativeZoom: t.max, attribution: t.by }).addTo(map.current);
    l.on('tileerror', () => setNoTiles(true)); l.on('tileload', () => setNoTiles(false));
    tiles.current = l;
    return () => { l.remove(); };
  }, [layer, geoKey]);

  // Warehouses
  useEffect(() => {
    const group = L.layerGroup(Object.values(hubs || {}).map((h) => L.marker([h.lat, h.lng], { interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="m-hub"><i></i>${h.city}</div>` }) }))).addTo(map.current);
    return () => { group.remove(); };
  }, [Object.keys(hubs || {}).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trucks
  useEffect(() => {
    const m = map.current, all = Object.values(fleet);
    Object.keys(marks.current).filter((id) => !fleet[id]).forEach((id) => { marks.current[id].remove(); delete marks.current[id]; });
    all.forEach((v) => {
      const lv = levelOf(v), at = [v.gps_lat, v.gps_lng];
      const html = `<div class="m-truck ${lv} ${focus?.id === v.vehicle_id ? 'on' : ''}"><span>${v.vehicle_id.slice(0, -3)}</span>${v.vehicle_id.slice(-3)} <b>${deg(warmest(v)).replace(' C', '')}</b></div>`;
      let mk = marks.current[v.vehicle_id];
      if (!mk) {
        mk = L.marker(at, { icon: L.divIcon({ className: '', html }), title: `Open ${v.name}`, riseOnHover: true }).addTo(m);
        mk.on('click', () => open.current(v.vehicle_id));
        marks.current[v.vehicle_id] = mk;
      }
      mk.setLatLng(at);
      if (mk.html !== html) { mk.html = html; mk.setIcon(L.divIcon({ className: '', iconSize: [0, 0], html })); }
      mk.setZIndexOffset({ crit: 500, warn: 300, ok: 0 }[lv]);
    });
    if (!fitted.current && all.length) {
      fitted.current = true;
      m.fitBounds(L.latLngBounds([...all.map((v) => [v.gps_lat, v.gps_lng]), ...Object.values(hubs || {}).map((h) => [h.lat, h.lng])]), { padding: [window.innerWidth < 700 ? 36 : 84, 36], maxZoom: 10, animate: false });
    }
  }, [fleet, hubs, focus]);

  useEffect(() => {
    const v = focus && fleet[focus.id];
    route.current?.remove(); route.current = null;
    if (!v) return;
    if (v.trip_id) route.current = L.polyline(v.waypoints, { color: css('--primary'), weight: 4, interactive: false }).addTo(map.current);
    map.current.setView([v.gps_lat, v.gps_lng], Math.max(map.current.getZoom(), 10));
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="map-box">
      <div ref={el} className="map" role="application" aria-label="Map of trucks" />
      <Choice label="Map style" value={layer} onChange={setLayer} items={[['map', 'Map'], ['satellite', 'Satellite']]} />
      {noTiles && <div className="map-note" role="alert">The map background could not load. Truck positions are still live. <button type="button" className="b" onClick={() => { setNoTiles(false); tiles.current.redraw(); }}>Retry</button></div>}
    </div>
  );
}
