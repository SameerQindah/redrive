// Map helpers for the nearby-cars map (SR-09). Pure functions, no map library here.

// Great-circle distance in km.
export function kmBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// One pin per pick-up location (SR-09.5): cars whose pick-up points are the same (to ~10 m) share a pin
// that shows how many they are; a pin with one car shows its daily price (SR-09.2). Cars without
// coordinates get no pin. Groups keep the order of `cars`, and the cars in a group are cheapest first.
export function groupByLocation(cars) {
  const groups = new Map();
  cars.forEach((c) => {
    const p = c.pickupLocation;
    if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lng)) return;
    const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
    if (!groups.has(key)) groups.set(key, { key, pos: { lat: p.lat, lng: p.lng }, cars: [] });
    groups.get(key).cars.push(c);
  });
  return [...groups.values()].map((g) => {
    g.cars.sort((a, b) => a.dailyPrice - b.dailyPrice);
    return { ...g, count: g.cars.length, minPrice: g.cars[0].dailyPrice };
  });
}

// Text on a pin: the price of a single car, or the number of cars at the location.
export const pinText = (g, money) => (g.count === 1 ? money(g.minPrice) : `${g.count} سيارات`);
