import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Small map: click to drop the warehouse. `near` are the existing warehouses, for orientation.
export default function PlacePicker({ lat, lng, near, onPick }) {
  const el = useRef(null), map = useRef(null), pin = useRef(null), cb = useRef(onPick);
  cb.current = onPick;
  useEffect(() => {
    const m = L.map(el.current, { zoomSnap: 0.5 });
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Tiles © Esri' }).addTo(m);
    if (near.length) m.fitBounds(L.latLngBounds(near.map((n) => [n.lat, n.lng])), { padding: [24, 24], maxZoom: 9 }); else m.setView([11, 77.7], 7);
    near.forEach((n) => L.circleMarker([n.lat, n.lng], { radius: 5, color: '#111', weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(n.city).addTo(m));
    m.on('click', (e) => { const p = e.latlng.wrap(); cb.current(p.lat.toFixed(4), p.lng.toFixed(4)); });
    map.current = m;
    return () => { m.remove(); map.current = null; pin.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ok = lat !== '' && lng !== '' && Math.abs(+lat) <= 85 && Math.abs(+lng) <= 180;
    if (!map.current) return;
    pin.current?.remove(); pin.current = null;
    if (!ok) return;
    pin.current = L.marker([+lat, +lng], { icon: L.divIcon({ className: '', html: '<i class="fg-pin"></i>', iconSize: [0, 0] }), interactive: false }).addTo(map.current);
    if (!map.current.getBounds().contains([+lat, +lng])) map.current.panTo([+lat, +lng]);
  }, [lat, lng]);
  return <div ref={el} className="fg-map" role="application" aria-label="Click the map to place the warehouse" />;
}
