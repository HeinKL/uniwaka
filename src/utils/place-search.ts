import { Platform } from 'react-native';

import { CAMPUS } from '@/data/campus';
import { PLACES, POPULAR_PLACES } from '@/data/places';
import type { Coord } from '@/data/types';

export type PlaceSuggestion = {
  id: string;
  /** Short name to use as the spot name, e.g. "Kingsland station" or "12 New North Road" */
  name: string;
  /** Suburb / city, shown under the name */
  detail: string;
  coord: Coord;
};

/**
 * Photon refuses Android's default network client (okhttp's user agent gets 403), so name the
 * app instead. Not on web: browsers send their own (accepted), and a custom header there would
 * add a CORS preflight.
 */
const PHOTON_HEADERS: Record<string, string> =
  Platform.OS === 'web'
    ? {}
    : { 'User-Agent': 'Uniwaka/1.0 (non-profit community carpool app, Auckland NZ)' };

/** Auckland region (minLon, minLat, maxLon, maxLat): every trip starts or ends near Unitec. */
const AUCKLAND_BBOX = '174.2,-37.4,175.6,-36.1';

/** Popular spots whose name contains the query: instant, no network. */
export function localSuggestions(query: string): PlaceSuggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  return POPULAR_PLACES.filter((p) => p.toLowerCase().includes(q)).map((p) => ({
    id: `local:${p}`,
    name: p,
    detail: 'Popular spot',
    coord: PLACES[p],
  }));
}

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_id?: number;
    osm_type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    city?: string;
    countrycode?: string;
  };
};

/**
 * Address and place search in the Auckland region, biased towards the campus.
 * Uses Photon (photon.komoot.io), a free OpenStreetMap geocoder built for search-as-you-type.
 * It's fair-use only: before launch, switch to a paid provider (e.g. Google Places
 * Autocomplete behind a Supabase Edge Function) or self-host Photon.
 */
export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const url =
    `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=en` +
    `&bbox=${AUCKLAND_BBOX}&lat=${CAMPUS.coord.latitude}&lon=${CAMPUS.coord.longitude}`;
  const res = await fetch(url, { signal, headers: PHOTON_HEADERS });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const json = (await res.json()) as { features?: PhotonFeature[] };

  const seen = new Set<string>();
  const out: PlaceSuggestion[] = [];
  for (const f of json.features ?? []) {
    const p = f.properties;
    if (p.countrycode && p.countrycode !== 'NZ') continue;
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const name = p.name ?? street;
    if (!name) continue;
    const area = p.district ?? p.locality;
    const detail = [p.name && street ? street : null, area, p.city]
      .filter((x, i, xs): x is string => Boolean(x) && xs.indexOf(x) === i)
      .join(', ');
    const key = `${name}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [longitude, latitude] = f.geometry.coordinates;
    out.push({
      id: `${p.osm_type ?? ''}${p.osm_id ?? key}`,
      name,
      detail,
      coord: { latitude, longitude },
    });
  }
  return out;
}

type ReverseProps = PhotonFeature['properties'] & { postcode?: string; state?: string };

const reverseCache = new Map<string, Promise<ReverseProps | null>>();

/**
 * What's at a map point (Photon's reverse lookup, same fair-use terms as search above). Each
 * point is looked up once per app session; a failed lookup can be retried later.
 */
function reverse(coord: Coord): Promise<ReverseProps | null> {
  const key = `${coord.latitude.toFixed(5)},${coord.longitude.toFixed(5)}`;
  const cached = reverseCache.get(key);
  if (cached) return cached;
  const lookup = (async () => {
    const url = `https://photon.komoot.io/reverse?lat=${coord.latitude}&lon=${coord.longitude}&lang=en&limit=1`;
    const res = await fetch(url, { headers: PHOTON_HEADERS });
    if (!res.ok) throw new Error(`Address lookup failed (${res.status})`);
    const json = (await res.json()) as { features?: { properties: ReverseProps }[] };
    return json.features?.[0]?.properties ?? null;
  })().catch(() => {
    // Let a later look retry after a network hiccup
    reverseCache.delete(key);
    return null;
  });
  reverseCache.set(key, lookup);
  return lookup;
}

/**
 * The street address of a map point, e.g. "1003 New North Road, Mount Albert, Auckland 1025",
 * or null when none is found.
 */
export async function streetAddress(coord: Coord): Promise<string | null> {
  const p = await reverse(coord);
  if (!p) return null;
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const first = street || p.name;
  if (!first) return null;
  const area = p.district ?? p.locality;
  // NZ style: "Auckland 1025" (Photon's city is often the local board, e.g. Albert-Eden)
  const city = [p.state ?? p.city, p.postcode].filter(Boolean).join(' ');
  return [first, area, city]
    .filter((x, i, xs): x is string => Boolean(x) && xs.indexOf(x) === i)
    .join(', ');
}

/** The suburb of a map point, e.g. "New Lynn", or null when none is found. */
export async function suburbOf(coord: Coord): Promise<string | null> {
  const p = await reverse(coord);
  return p ? (p.district ?? p.locality ?? p.city ?? null) : null;
}
