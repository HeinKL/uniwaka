import { CAMPUS } from '@/data/campus';
import type { Coord, Direction, Ride, SeatRequest } from '@/data/types';

import type { RouteTable } from './routing';

/*
 * Ride timing. A trip's `departAt` is the time AT UNITEC: arrival for `toCampus`, leaving time
 * for `fromCampus`. Pickups add time, so a driver going to Unitec leaves earlier to keep the
 * arrival; one coming home gets back later.
 *
 * Drive times come from real road routes (`RouteTable`, see routing.ts), with a rush-hour factor
 * on weekday peaks, plus 2 min per stop. Pass the current `routes` snapshot from `useRides()`.
 *
 * The database keeps a rougher, more lenient straight-line check as a backstop
 * (supabase/migrations/0004_routed_timing.sql), since it can't call the routing server.
 */

/** Minutes to stop and let someone in or out. */
export const STOP_MIN = 2;
/** How far a driver's time at Unitec may be from a rider's and still match. */
export const TIME_WINDOW_MIN = 30;
/** Pickup spots should be reached this early. */
export const BE_EARLY_MIN = 5;
/** "On the way": a stop may add at most this many minutes, or 25% of the drive if longer. */
export const MIN_DETOUR_MIN = 5;

/** Weekday peaks (Auckland) and how much longer drives take then. No live traffic yet. */
const RUSH_HOURS: [number, number][] = [
  [7 * 60, 9 * 60 + 30],
  [15 * 60, 18 * 60 + 30],
];
const RUSH_FACTOR = 1.3;

const MIN = 60_000;

/** How much longer drives take around this time (1 = normal, 1.3 = weekday rush hour). */
export function rushFactor(at: Date) {
  const day = at.getDay();
  if (day === 0 || day === 6) return 1;
  const m = at.getHours() * 60 + at.getMinutes();
  return RUSH_HOURS.some(([from, to]) => m >= from && m <= to) ? RUSH_FACTOR : 1;
}

/** Driving minutes from a to b around time `at`. */
export function driveMin(routes: RouteTable, a: Coord, b: Coord, at?: Date) {
  return routes.min(a, b) * (at ? rushFactor(at) : 1);
}

/** A rider's stop: pickup (to Unitec) or drop-off (from Unitec). */
export type Stop = { memberId: string; place: string; spot: Coord };
export type PlannedStop = Stop & { at: Date };

export type RidePlan = {
  /** When the driver leaves their spot (to Unitec) or Unitec (from Unitec) */
  leaveAt: Date;
  /** When the driver reaches Unitec (to Unitec) or their spot (from Unitec) */
  arriveAt: Date;
  directMin: number;
  totalMin: number;
  /** Minutes the stops add to the direct drive */
  extraMin: number;
  /** Stops in the order the driver reaches them, with estimated times */
  stops: PlannedStop[];
};

type RideTiming = Pick<Ride, 'direction' | 'spot' | 'departAt'>;

/** The ride's start and end: the driver's spot and the campus, in driving order. */
export function routeEnds(ride: Pick<Ride, 'direction' | 'spot'>): [Coord, Coord] {
  return ride.direction === 'toCampus' ? [ride.spot, CAMPUS.coord] : [CAMPUS.coord, ride.spot];
}

/** Plan a ride with the given stops, keeping the time at Unitec fixed. */
export function planRide(routes: RouteTable, ride: RideTiming, stops: Stop[]): RidePlan {
  const [start, end] = routeEnds(ride);
  const unitec = new Date(ride.departAt);
  const rush = rushFactor(unitec);
  const leg = (a: Coord, b: Coord) => routes.min(a, b) * rush;
  const ordered = [...stops].sort((a, b) => routes.min(start, a.spot) - routes.min(start, b.spot));

  let t = 0;
  let prev = start;
  const offsets = ordered.map((s) => {
    t += leg(prev, s.spot);
    const at = t;
    t += STOP_MIN;
    prev = s.spot;
    return at;
  });
  t += leg(prev, end);

  const directMin = leg(start, end);
  const leave = ride.direction === 'toCampus' ? unitec.getTime() - t * MIN : unitec.getTime();
  return {
    leaveAt: new Date(leave),
    arriveAt: new Date(leave + t * MIN),
    directMin,
    totalMin: t,
    extraMin: t - directMin,
    stops: ordered.map((s, i) => ({ ...s, at: new Date(leave + offsets[i] * MIN) })),
  };
}

/** The road path a ride takes: start, its stops in order, end. */
export function rideLine(routes: RouteTable, ride: RideTiming, stops: Stop[]) {
  const [start, end] = routeEnds(ride);
  const ordered = planRide(routes, ride, stops).stops.map((s) => s.spot);
  return routes.line([start, ...ordered, end]);
}

/**
 * Is `via` on the driver's way? True when stopping there adds at most
 * max(5 min, 25% of the drive), using road times.
 */
export function onTheWay(routes: RouteTable, start: Coord, end: Coord, via: Coord) {
  const direct = routes.min(start, end);
  const detour = routes.min(start, via) + routes.min(via, end) - direct;
  return detour <= Math.max(MIN_DETOUR_MIN, 0.25 * direct);
}

/** Accepted riders' stops on a ride (riders without a pickup spot meet at the ride's own spot). */
export function acceptedStops(ride: Ride): Stop[] {
  return ride.requests
    .filter((q) => q.status === 'accepted' && q.pickup)
    .map((q) => ({ memberId: q.memberId, place: q.pickup!.place, spot: q.pickup!.spot }));
}

/** When requests close: `noticeMin` before the driver would have to leave. */
export function requestCutoff(ride: Ride, plan: RidePlan) {
  return new Date(plan.leaveAt.getTime() - ride.noticeMin * MIN);
}

export type JoinCheck =
  | { ok: true; plan: RidePlan; cutoff: Date; stop: PlannedStop | undefined }
  | { ok: false; reason: 'closed' | 'too-far' | 'full'; plan: RidePlan; cutoff: Date };

/** Can this rider still join (seats, the driver's extra-time limit, and the request cutoff)? */
export function canJoin(
  routes: RouteTable,
  ride: Ride,
  rider: Stop,
  now: number,
  seatsFree: number,
): JoinCheck {
  const plan = planRide(routes, ride, [...acceptedStops(ride), rider]);
  const cutoff = requestCutoff(ride, plan);
  if (seatsFree <= 0) return { ok: false, reason: 'full', plan, cutoff };
  if (now > cutoff.getTime()) return { ok: false, reason: 'closed', plan, cutoff };
  if (plan.extraMin > ride.maxExtraMin + 0.5) return { ok: false, reason: 'too-far', plan, cutoff };
  return { ok: true, plan, cutoff, stop: plan.stops.find((s) => s.memberId === rider.memberId) };
}

/**
 * Does a driver's time at Unitec suit a rider's? To Unitec: the driver arrives at or up to
 * 30 min before the rider needs to. From Unitec: the driver leaves at or up to 30 min after.
 */
export function timeFits(direction: Direction, driverAt: string, riderAt: string) {
  const diff = (new Date(driverAt).getTime() - new Date(riderAt).getTime()) / MIN;
  return direction === 'toCampus'
    ? diff <= 0 && diff >= -TIME_WINDOW_MIN
    : diff >= 0 && diff <= TIME_WINDOW_MIN;
}

/** Whole minutes, never below zero. */
export const mins = (m: number) => Math.max(0, Math.round(m));

export type PendingInfo = {
  request: SeatRequest;
  stop: Stop | null;
  /** The ride's plan if this request is accepted (on top of those already accepted) */
  plan: RidePlan;
  /** Minutes this rider adds on top of the current plan */
  addedMin: number;
  cutoff: Date;
  /** Past the request cutoff: hidden from the driver's inbox, can still be accepted from the ride */
  expired: boolean;
  /** Would take the ride over the driver's extra-time limit */
  overLimit: boolean;
};

/** What each pending request on a ride would cost the driver. */
export function pendingInfo(
  routes: RouteTable,
  ride: Ride,
  now: number,
): { base: RidePlan; pending: PendingInfo[] } {
  const accepted = acceptedStops(ride);
  const base = planRide(routes, ride, accepted);
  const pending = ride.requests
    .filter((q) => q.status === 'pending')
    .map((request) => {
      const stop = request.pickup
        ? { memberId: request.memberId, place: request.pickup.place, spot: request.pickup.spot }
        : null;
      const plan = planRide(routes, ride, stop ? [...accepted, stop] : accepted);
      const cutoff = requestCutoff(ride, plan);
      return {
        request,
        stop,
        plan,
        addedMin: plan.totalMin - base.totalMin,
        cutoff,
        expired: now > cutoff.getTime(),
        overLimit: plan.extraMin > ride.maxExtraMin + 0.5,
      };
    });
  return { base, pending };
}

/** Pending requests the driver should still decide on (not past the cutoff). */
export const freshPending = (routes: RouteTable, ride: Ride, now: number) =>
  pendingInfo(routes, ride, now).pending.filter((p) => !p.expired);
