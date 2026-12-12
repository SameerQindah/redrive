import L from 'leaflet';

// The map background: OpenStreetMap data, free and without a key. OpenFreeMap sends it as vectors, so the names
// can be Arabic (the ready-made OpenStreetMap pictures use local names, many of them in Hebrew). The pictures
// are the fallback when the vector map cannot start, for example without WebGL.
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const PICTURES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

// Arabic name; else the local, English or Latin one, whichever first is not written in Hebrew; else no label.
const inHebrew = (field) => ['any', ...[...'אבגדהוזחטיכלמנסעפצקרשת'].map((c) => ['in', c, ['get', field]])];
const NAME = ['case', ['has', 'name:ar'], ['get', 'name:ar'],
  ...['name', 'name_en', 'name:latin'].flatMap((field) => [['all', ['has', field], ['!', inHebrew(field)]], ['get', field]]), ''];

export function arabicStyle(style) {
  const layers = style.layers.map((l) => (
    JSON.stringify(l.layout?.['text-field'] || '').includes('name') ? { ...l, layout: { ...l.layout, 'text-field': NAME } } : l
  ));
  return { ...style, layers };
}

async function vectorLayer() {
  const [res, gl, worker] = await Promise.all([
    fetch(STYLE),
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ]);
  if (!res.ok) throw new Error(`map style ${res.status}`);
  gl.setWorkerUrl(worker.default);
  const { maplibreGL } = await import('@maplibre/maplibre-gl-leaflet');
  return maplibreGL({ style: arabicStyle(await res.json()), interactive: false });
}

// Adds the background to a Leaflet map and returns a function that stops it. `onOffline` is told
// when parts of the map could not be loaded (true) and when they arrive (false).
export function addBaseMap(map, onOffline) {
  let stopped = false;
  const pictures = () => {
    L.tileLayer(PICTURES, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>' })
      .on('tileload', () => onOffline(false))
      .on('tileerror', () => onOffline(true))
      .addTo(map);
  };
  vectorLayer().then((layer) => {
    if (stopped) return;
    try { layer.addTo(map); } catch (e) { layer.remove(); throw e; }
    const gl = layer.getMaplibreMap();
    gl.on('error', (e) => { if (e.tile) onOffline(true); });
    gl.on('sourcedata', (e) => { if (e.tile) onOffline(false); });
  }).catch((e) => {
    if (stopped) return;
    console.warn('Vector map unavailable, using pictures:', e.message);
    pictures();
  });
  return () => { stopped = true; };
}
