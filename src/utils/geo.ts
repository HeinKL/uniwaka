import type { Coord } from '@/data/types';

/** Rough bounding box for New Zealand (incl. Stewart Island, excl. Chathams). */
export function isInNewZealand({ latitude, longitude }: Coord) {
  return latitude <= -34 && latitude >= -47.5 && longitude >= 166 && longitude <= 179;
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: Coord, b: Coord) {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function formatDistance(km: number) {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

/** Map region (deltas in degrees) that comfortably fits a radius around `center`. */
export function regionFor(center: Coord, radiusKm: number) {
  const latDelta = (radiusKm * 2.4) / 111;
  const lonDelta = latDelta / Math.cos((center.latitude * Math.PI) / 180);
  return { ...center, latitudeDelta: latDelta, longitudeDelta: lonDelta };
}

/** Extra distance (km) a driver adds by going start → via → end instead of start → end. */
export function detourKm(start: Coord, end: Coord, via: Coord) {
  return distanceKm(start, via) + distanceKm(via, end) - distanceKm(start, end);
}

/** Minimum allowed detour; longer trips may detour up to 25% of their length. */
export const MIN_DETOUR_KM = 2;

/**
 * Is `via` on the way from `start` to `end`? Straight-line estimate: true when
 * stopping there adds at most max(2 km, 25% of the trip). Points behind the start,
 * past the end, or off to the side add a large detour and are excluded.
 * Swap for a real routing API (e.g. Google Routes) before launch.
 */
export function isOnTheWay(start: Coord, end: Coord, via: Coord) {
  const allowed = Math.max(MIN_DETOUR_KM, 0.25 * distanceKm(start, end));
  return detourKm(start, end, via) <= allowed;
}

/**
 * The two corners (south-west, north-east) of the box around these points, so a map can frame a
 * whole road route without passing every point of it.
 */
export function boundsOf(points: Coord[]): Coord[] {
  if (points.length === 0) return [];
  let s = Infinity;
  let w = Infinity;
  let n = -Infinity;
  let e = -Infinity;
  for (const p of points) {
    s = Math.min(s, p.latitude);
    n = Math.max(n, p.latitude);
    w = Math.min(w, p.longitude);
    e = Math.max(e, p.longitude);
  }
  return [
    { latitude: s, longitude: w },
    { latitude: n, longitude: e },
  ];
}
