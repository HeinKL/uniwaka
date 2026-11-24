import type { Coord, Direction, Trip } from './types';

/**
 * The single destination for now: every ride goes to or from here.
 * Coordinates are approximate (Unitec Mt Albert campus, Carrington Road, Auckland).
 */
export const CAMPUS = {
  name: 'Unitec',
  fullName: 'Unitec, Mt Albert campus',
  coord: { latitude: -36.8797, longitude: 174.707 } satisfies Coord,
};

export const DIRECTION_LABEL: Record<Direction, string> = {
  toCampus: `To ${CAMPUS.name}`,
  fromCampus: `From ${CAMPUS.name}`,
};

/** From/to names for display, e.g. { from: 'Grey Lynn shops', to: 'Unitec' }. */
export function routeOf(trip: Pick<Trip, 'direction' | 'place'>) {
  return trip.direction === 'toCampus'
    ? { from: trip.place, to: CAMPUS.name }
    : { from: CAMPUS.name, to: trip.place };
}

/** The driver's route as [start, end] coordinates. */
export function endpoints(trip: Pick<Trip, 'direction' | 'spot'>): [Coord, Coord] {
  return trip.direction === 'toCampus' ? [trip.spot, CAMPUS.coord] : [CAMPUS.coord, trip.spot];
}

/** Where riders meet the driver: the spot on the way in, the campus on the way home. */
export function meetingPoint(trip: Pick<Trip, 'direction' | 'place'>) {
  return trip.direction === 'toCampus' ? trip.place : CAMPUS.fullName;
}
