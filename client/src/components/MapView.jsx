import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addBaseMap } from '../baseMap.js';
import { money } from '../labels.js';
import { groupByLocation, kmBetween, pinText } from '../mapPins.js';

const PALESTINE = { lat: 31.9, lng: 35.2 };
const AREA_ZOOM = 11; // about the 20 km search radius on a laptop screen
const MOVE_KM = 1; // moving the map further than this searches around the new centre

// A rounded "price tag" pin, dark when selected (styles in styles.css).
function pinIcon(text, on) {
  const tag = document.createElement('span');
  tag.textContent = text;
  return L.divIcon({ html: tag, className: `price-pin${on ? ' on' : ''}`, iconSize: null });
}

// Interactive map of the cars around `center` (SR-09), on OpenStreetMap: one pin per pick-up location, the
// user's own location, and the search radius. Moving the map calls onMove with the new centre, so the page
// searches there; `recenterKey` changes when the page itself moves the area (city picked, location found).
export default function MapView({ cars, center, user, radiusKm = 20, recenterKey, zoom = AREA_ZOOM, selectedKey, onSelect, onMove, label = 'خريطة السيارات', showHidden = true, children }) {
  const box = useRef(null);
  const markers = useRef(new Map());
  const latest = useRef({});
  useEffect(() => { latest.current = { center, onMove, onSelect }; });
  const [map, setMap] = useState(null);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const groups = groupByLocation(cars);
  const hidden = cars.length - groups.reduce((n, g) => n + g.count, 0);

  useEffect(() => {
    const start = latest.current.center;
    // The wheel scrolls the page until the user clicks the map.
    const m = L.map(box.current, { scrollWheelZoom: false, zoomControl: false, inertiaMaxSpeed: 400 }).setView(start || PALESTINE, start ? AREA_ZOOM : 9);
    L.control.zoom({ zoomInTitle: 'قرّب', zoomOutTitle: 'بعّد' }).addTo(m);
    m.attributionControl.setPrefix(false);
    const stopBase = addBaseMap(m, setOffline);
    // After the user pans or zooms (SR-09.4): search around the new centre when it moved far enough.
    m.on('moveend', () => {
      const { lat, lng } = m.getCenter(); const cur = latest.current.center;
      if (cur && kmBetween({ lat, lng }, cur) > MOVE_KM) latest.current.onMove?.({ lat, lng });
    });
    m.on('click', () => { m.scrollWheelZoom.enable(); latest.current.onSelect?.(null); });
    m.on('mouseout', () => m.scrollWheelZoom.disable());
    const resize = new ResizeObserver(() => m.invalidateSize({ pan: false }));
    resize.observe(box.current);
    const pins = markers.current;
    setMap(m);
    return () => { stopBase(); resize.disconnect(); pins.clear(); m.remove(); setMap(null); };
  }, [attempt]);

  // The page moved the area: centre the map there.
  useEffect(() => {
    if (map && center) map.setView(center, zoom, { animate: false });
  }, [map, recenterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pins follow the results (search, filters, map moves) without moving the map.
  const pinsKey = JSON.stringify(groups.map((g) => [g.key, g.count, g.minPrice]));
  useEffect(() => {
    if (!map) return;
    const pins = markers.current;
    const keys = new Set(groups.map((g) => g.key));
    pins.forEach((m, k) => { if (!keys.has(k)) { m.remove(); pins.delete(k); } });
    groups.forEach((g) => {
      const title = g.count === 1 ? `${g.cars[0].brand} ${g.cars[0].model} · ${money(g.minPrice)}/يوم` : `${g.count} سيارات بنفس الموقع`;
      const icon = pinIcon(pinText(g, money), g.key === selectedKey);
      let m = pins.get(g.key);
      if (!m) {
        const open = () => latest.current.onSelect?.(g.key);
        m = L.marker(g.pos, { icon }).on('click', open).on('keydown', (e) => { if (e.originalEvent.key === 'Enter') open(); }).addTo(map);
        pins.set(g.key, m);
      } else m.setIcon(icon);
      m.setZIndexOffset(g.key === selectedKey ? 10000 : g.count);
      const el = m.getElement();
      el.title = title;
      el.setAttribute('aria-label', title);
    });
    // Without a search area (one car's page), fit the map to the pins.
    if (!latest.current.center && groups.length === 1) map.setView(groups[0].pos, 14, { animate: false });
    else if (!latest.current.center && groups.length > 1) map.fitBounds(L.latLngBounds(groups.map((g) => g.pos)), { padding: [48, 48], animate: false });
  }, [map, pinsKey, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The user's own location (SR-09.1) and the search radius around the area.
  useEffect(() => {
    if (!map || !user) return undefined;
    const me = L.marker(user, { icon: L.divIcon({ className: 'me-pin', iconSize: [20, 20] }), alt: 'موقعك', keyboard: false, zIndexOffset: 20000 })
      .bindTooltip('إنت هون', { permanent: true, opacity: 1, direction: 'bottom', offset: [0, 10], className: 'me-tip' }).addTo(map);
    return () => { me.remove(); };
  }, [map, user?.lat, user?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!map || !center) return undefined;
    const circle = L.circle(center, { radius: radiusKm * 1000, interactive: false, color: '#2F6BFF', opacity: 0.35, weight: 1, fillOpacity: 0.04 }).addTo(map);
    return () => { circle.remove(); };
  }, [map, center?.lat, center?.lng, radiusKm]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="map-wrap">
        <div className="map-box" ref={box} role="region" aria-label={label} />
        {children}
      </div>
      {offline && (
        <div className="row" role="status" style={{ gap: 8 }}>
          <span className="muted small">في جزء من الخريطة ما حمّل. تأكد من الإنترنت.</span>
          <button type="button" className="btn secondary sm" onClick={() => { setOffline(false); setAttempt((a) => a + 1); }}>جرّب مرة ثانية</button>
        </div>
      )}
      {hidden > 0 && showHidden && <span className="muted small">{hidden === 1 ? 'في سيارة وحدة' : `في ${hidden} سيارات`} بدون موقع على الخريطة، بتلاقيهم بالقائمة.</span>}
    </div>
  );
}
