import { distanceKm } from '@/utils/geo';

import { CAMPUS } from './campus';
import type { Coord } from './types';

/** Common meeting spots around Unitec (approximate coordinates), offered as quick picks. */
export const PLACES = {
  'Grey Lynn shops': { latitude: -36.86, longitude: 174.733 },
  'Ponsonby Road': { latitude: -36.856, longitude: 174.744 },
  'Kingsland station': { latitude: -36.872, longitude: 174.744 },
  'Mt Eden Village': { latitude: -36.8786, longitude: 174.757 },
  'Pt Chevalier shops': { latitude: -36.8655, longitude: 174.7105 },
  'Mt Albert shops': { latitude: -36.884, longitude: 174.721 },
  'Sandringham Road': { latitude: -36.889, longitude: 174.737 },
  'Avondale shops': { latitude: -36.8965, longitude: 174.6935 },
  'New Lynn station': { latitude: -36.908, longitude: 174.6845 },
  'Mt Roskill shops': { latitude: -36.905, longitude: 174.738 },
  'Onehunga Mall': { latitude: -36.923, longitude: 174.7845 },
  'Henderson station': { latitude: -36.881, longitude: 174.631 },
} satisfies Record<string, Coord>;

type PlaceName = keyof typeof PLACES;

export const POPULAR_PLACES = Object.keys(PLACES) as PlaceName[];

export const NEIGHBORHOODS = [
  'Grey Lynn',
  'Ponsonby',
  'Kingsland',
  'Mt Eden',
  'Pt Chevalier',
  'Mt Albert',
  'Sandringham',
  'Avondale',
  'New Lynn',
  'Mt Roskill',
  'Onehunga',
  'Henderson',
];

/** Rough road distance to campus: straight line × 1.3, rounded. */
export function tripKm(a: Coord, b: Coord = CAMPUS.coord) {
  return Math.max(1, Math.round(distanceKm(a, b) * 1.3));
}

/**
 * Rough average for a petrol car, kg CO₂ per km. Demo figure only — swap in
 * NZ Ministry for the Environment emission factors for real reporting.
 */
export const CO2_KG_PER_KM = 0.17;

/** Weekly goal shown in the retention progress bar. */
export const WEEKLY_GOAL = 5;

/** Campus-wide monthly goal (demo numbers). */
export const COMMUNITY_GOAL = { done: 412, target: 500 };

/** A friendly name for a dropped pin: "Near <closest quick-pick spot>", if one is close. */
export function nearbyName(coord: Coord) {
  let best: { name: string; km: number } | null = null;
  for (const name of POPULAR_PLACES) {
    const km = distanceKm(coord, PLACES[name]);
    if (!best || km < best.km) best = { name, km };
  }
  return best && best.km <= 2 ? `Near ${best.name}` : 'Pinned spot';
}

/** Where a member's usual spot is: its exact pin, else the named popular spot, else unknown. */
export function usualCoord(
  profile: { routeFrom: string; spot: Coord | null } | null | undefined,
): Coord | undefined {
  if (!profile) return undefined;
  return profile.spot ?? PLACES[profile.routeFrom.trim() as keyof typeof PLACES];
}
