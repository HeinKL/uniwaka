import * as Location from 'expo-location';
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { CAMPUS, endpoints } from '@/data/campus';
import { CO2_KG_PER_KM, nearbyName, tripKm, usualCoord } from '@/data/places';
import type {
  Coord,
  Direction,
  Member,
  NewNeedInput,
  NewRideInput,
  Profile,
  Ride,
  RideNeed,
  SeatRequest,
} from '@/data/types';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { isInNewZealand } from '@/utils/geo';
import { getRoutes, subscribeRoutes, type RouteTable } from '@/utils/routing';
import { acceptedStops, onTheWay, planRide, requestCutoff, type Stop } from '@/utils/timing';
import { notify } from '@/utils/notify';

/**
 * The signed-in member's id inside the app. Rows from Supabase are mapped so the
 * current user's real UUID becomes `ME`; that keeps the selectors below simple.
 */
export const ME = 'me';

/** Map centre when the device location can't be used. */
const FALLBACK_CENTER = CAMPUS.coord;

/** How far back to load trips (for the Past tab and weekly stats). */
const HISTORY_DAYS = 30;

/* ---------- Pure helpers (usable anywhere) ---------- */

export const isMyRide = (ride: Ride) => ride.driver.id === ME;
export const isMyNeed = (need: RideNeed) => need.rider.id === ME;
export const myRequest = (ride: Ride): SeatRequest | undefined =>
  ride.requests.find((r) => r.memberId === ME);
export const acceptedCount = (ride: Ride) =>
  ride.requests.filter((r) => r.status === 'accepted').length;
export const seatsLeft = (ride: Ride) => ride.seatsTotal - acceptedCount(ride);
/** Over: its time at Unitec has passed, or (rides) the driver already finished it. */
export const isPast = (item: { departAt: string; finished?: boolean }, now: number) =>
  Boolean(item.finished) || new Date(item.departAt).getTime() < now;

/** True when I actually shared this trip (rode in it, or drove with at least one rider). */
export const iShared = (ride: Ride) =>
  !ride.cancelled &&
  (isMyRide(ride) ? acceptedCount(ride) > 0 : myRequest(ride)?.status === 'accepted');

/**
 * Where a ride stands for me as a rider. One source of truth for the colours on ride cards, map
 * pins and notifications (rider blue, strongest when confirmed; grey when it's no longer possible):
 * - available: seats free, still open, I haven't asked
 * - requested: I asked, waiting for the driver
 * - accepted: confirmed, I'm riding
 * - closed: requests closed (unanswered, or turned down, which riders see the same way)
 * - full: no seats left and I haven't asked
 * - completed: a past ride I took
 * - cancelled: the driver cancelled it
 */
export type RiderStatus =
  'available' | 'requested' | 'accepted' | 'closed' | 'full' | 'completed' | 'cancelled';

export function riderStatus(
  routes: RouteTable,
  ride: Ride,
  now: number,
  /** Where I'd be picked up, for rides I haven't asked to join yet */
  pickup?: Stop | null,
): RiderStatus {
  const req = myRequest(ride);
  if (ride.cancelled) return 'cancelled';
  if (isPast(ride, now)) return req?.status === 'accepted' ? 'completed' : 'closed';
  if (req?.status === 'accepted') return 'accepted';
  const stop = req?.pickup ? { memberId: ME, ...req.pickup } : (pickup ?? null);
  const plan = planRide(routes, ride, [...acceptedStops(ride), ...(stop ? [stop] : [])]);
  const closed = now > requestCutoff(ride, plan).getTime();
  if (req) return closed ? 'closed' : 'requested';
  if (seatsLeft(ride) <= 0) return 'full';
  return closed ? 'closed' : 'available';
}

/** Loose match between two place names: any shared meaningful word. */
function placesMatch(a: string, b: string) {
  const words = (s: string) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
  const bw = new Set(words(b));
  return words(a).some((w) => bw.has(w));
}

/**
 * Is a rider at `riderSpot` on this driver's way? Same direction, and picking them up
 * (to campus) or dropping them off (from campus) adds only a few minutes on real roads.
 */
export const onDriversWay = (
  routes: RouteTable,
  driver: Pick<Ride, 'direction' | 'spot'>,
  rider: { direction: Ride['direction']; spot: Coord },
) => driver.direction === rider.direction && onTheWay(routes, ...endpoints(driver), rider.spot);

/** The ride's spot matches the member's usual spot (either direction). */
export const matchesRoute = (ride: Ride, profile: Profile) =>
  placesMatch(ride.place, profile.routeFrom);

/** Monday 00:00 (local time) of the week containing `now`. */
export function startOfWeek(now: number) {
  const d = new Date(now);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/* ---------- Location ---------- */

export type UserLocation = {
  status: 'locating' | 'ready';
  /** Map centre: the device position when inside NZ, otherwise the campus. */
  center: Coord;
  /** Why the fallback was used, if it was. */
  fallback?: 'denied' | 'outside-nz' | 'unavailable';
  /** Set when a dev-only test location stands in for the device position. */
  test?: boolean;
};

/** A spot picked on the map that stands in for the device location while testing. */
export type TestLocation = { name: string; coord: Coord };

/**
 * Dev builds only: the current test location, if any. Module-level so `currentPosition()`
 * (used outside React) sees it too; the store keeps it in sync.
 */
let testOverride: TestLocation | null = null;

/** Dev builds only: the test location standing in for the device, if one is set. */
export function getTestLocation(): TestLocation | null {
  return __DEV__ ? testOverride : null;
}

async function locate(): Promise<UserLocation> {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return { status: 'ready', center: FALLBACK_CENTER, fallback: 'denied' };
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    const coord = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
    return isInNewZealand(coord)
      ? { status: 'ready', center: coord }
      : { status: 'ready', center: FALLBACK_CENTER, fallback: 'outside-nz' };
  } catch {
    return { status: 'ready', center: FALLBACK_CENTER, fallback: 'unavailable' };
  }
}

/**
 * A fresh position for "Use current location". Returns null (with a reason) when
 * permission is denied, the fix fails, or the device is outside New Zealand.
 */
export async function currentPosition(): Promise<
  { coord: Coord } | { coord: null; reason: NonNullable<UserLocation['fallback']> }
> {
  if (__DEV__ && testOverride) return { coord: testOverride.coord };
  const fix = await locate();
  return fix.fallback ? { coord: null, reason: fix.fallback } : { coord: fix.center };
}

/* ---------- Supabase rows → app types ---------- */

type ProfileRef = { id: string; name: string; neighborhood: string } | null;

type TripRow = {
  id: string;
  kind: 'offer' | 'request';
  user_id: string;
  direction: Direction;
  place: string;
  lat: number;
  lng: number;
  depart_at: string;
  seats_total: number | null;
  repeat_weekly: boolean;
  notes: string | null;
  status: 'open' | 'matched';
  notice_min: number;
  cancelled_at: string | null;
  finished_at: string | null;
  max_extra_min: number;
  owner: ProfileRef;
  seat_requests: {
    id: string;
    rider_id: string;
    status: 'pending' | 'accepted';
    thanked: boolean;
    pickup_place: string | null;
    pickup_lat: number | null;
    pickup_lng: number | null;
    rider: ProfileRef;
  }[];
};

const TRIP_SELECT = `
  id, kind, user_id, direction, place, lat, lng, depart_at, seats_total, repeat_weekly, notes, status,
  notice_min, max_extra_min, cancelled_at, finished_at,
  owner:profiles!trips_user_id_fkey(id, name, neighborhood),
  seat_requests(id, rider_id, status, thanked, pickup_place, pickup_lat, pickup_lng,
    rider:profiles!seat_requests_rider_id_fkey(id, name, neighborhood))
`;

function mapRows(rows: TripRow[], myId: string) {
  const mid = (id: string) => (id === myId ? ME : id);
  const members: Record<string, Member> = {};
  const addMember = (p: ProfileRef, fallbackId: string) => {
    const id = mid(p?.id ?? fallbackId);
    members[id] ??= {
      id,
      name: p?.name ?? 'Member',
      neighborhood: p?.neighborhood ?? '',
      ridesGiven: 0,
    };
    return members[id];
  };

  const rides: Ride[] = [];
  const needs: RideNeed[] = [];
  for (const r of rows) {
    // A cancelled ride only matters to riders who had asked to join it
    if (r.cancelled_at && (r.user_id === myId || !r.seat_requests.some((q) => q.rider_id === myId)))
      continue;
    const owner = addMember(r.owner, r.user_id);
    const spot = { latitude: r.lat, longitude: r.lng };
    if (r.kind === 'offer') {
      owner.ridesGiven += 1;
      const requests: SeatRequest[] = r.seat_requests.map((q) => {
        addMember(q.rider, q.rider_id);
        return {
          id: q.id,
          memberId: mid(q.rider_id),
          status: q.status,
          thanked: q.thanked,
          pickup:
            q.pickup_place && q.pickup_lat !== null && q.pickup_lng !== null
              ? {
                  place: q.pickup_place,
                  spot: { latitude: q.pickup_lat, longitude: q.pickup_lng },
                }
              : undefined,
        };
      });
      rides.push({
        id: r.id,
        driver: owner,
        direction: r.direction,
        place: r.place,
        spot,
        departAt: r.depart_at,
        seatsTotal: r.seats_total ?? 1,
        requests,
        distanceKm: tripKm(spot),
        repeatWeekly: r.repeat_weekly,
        notes: r.notes ?? undefined,
        noticeMin: r.notice_min ?? 30,
        maxExtraMin: r.max_extra_min ?? 10,
        cancelled: Boolean(r.cancelled_at),
        finished: Boolean(r.finished_at),
        thanked: requests.find((q) => q.memberId === ME)?.thanked,
      });
    } else if (r.status === 'open') {
      needs.push({
        id: r.id,
        rider: owner,
        direction: r.direction,
        place: r.place,
        spot,
        departAt: r.depart_at,
      });
    }
  }
  return { rides, needs, members };
}

/* ---------- Store ---------- */

type RidesContextValue = {
  now: number;
  /** Known road drive times and route shapes; a new snapshot arrives as more are fetched. */
  routes: RouteTable;
  /** The device location, or the test location when one is set (dev builds only). */
  location: UserLocation;
  /** Dev builds only: a map-picked spot that stands in for the device location. */
  testLocation: TestLocation | null;
  setTestLocation: (loc: TestLocation | null) => void;
  /** The signed-in member's profile (from Supabase). */
  profile: Profile | null;
  /** True until the first load from the database finishes. */
  loading: boolean;
  rides: Ride[];
  needs: RideNeed[];
  members: Record<string, Member>;
  memberName: (id: string) => string;
  getRide: (id: string) => Ride | undefined;
  refresh: () => Promise<void>;
  /** Ask to join, to be picked up (to Unitec) or dropped off (from Unitec) at `pickup`. */
  requestSeat: (rideId: string, pickup: Pickup) => Promise<void>;
  cancelMyRequest: (rideId: string) => Promise<void>;
  acceptRequest: (rideId: string, memberId: string) => Promise<void>;
  declineRequest: (rideId: string, memberId: string) => Promise<void>;
  /**
   * Accept one or more requests on a ride after a short Undo window (no confirmation dialog).
   * Request ids waiting in that window are in `accepting`.
   */
  acceptWithUndo: (rideId: string, memberIds: string[]) => void;
  /** Cancel accepts still in their Undo window, for these riders only. */
  undoAccept: (rideId: string, memberIds: string[]) => void;
  accepting: Record<string, true>;
  /** Where I'd be picked up / dropped off for a trip this way: my request, my location or usual spot. */
  myPickup: (direction: Direction) => Pickup | null;
  /** Past trips I've shared with this member (either of us driving). */
  ridesTogether: (memberId: string) => number;
  /** Returns the new ride's id, or null if it failed (the user has been told why). */
  offerRide: (input: NewRideInput) => Promise<string | null>;
  cancelRide: (rideId: string) => Promise<void>;
  /** Move my ride's start (to Unitec) or end (from Unitec). Returns whether it was saved. */
  moveRide: (rideId: string, place: string, spot: Coord) => Promise<boolean>;
  thankDriver: (rideId: string) => Promise<void>;
  postNeed: (input: NewNeedInput) => Promise<string | null>;
  cancelNeed: (needId: string) => Promise<void>;
  /** Drive a rider who asked for a lift: creates my ride from `start` with them on board. */
  offerLift: (needId: string, start: Pickup | null) => Promise<string | null>;
  stats: { tripsShared: number; kmShared: number; co2SavedKg: number; thisWeek: number };
};

export type Pickup = { place: string; spot: Coord };

/** Seconds a one-tap Accept can be undone before it's sent. */
const UNDO_MS = 4000;

const RidesContext = createContext<RidesContextValue | null>(null);

/** Shows a database error to the user; returns true when there was none. */
function ok(error: { message: string } | null, what: string) {
  if (!error) return true;
  notify(`Couldn’t ${what}`, error.message);
  return false;
}

/**
 * Trips (ride offers and ride requests) and seat requests, stored in Supabase.
 * Loads on sign-in and stays live through a Realtime subscription.
 */
export function RidesProvider({ children }: { children: ReactNode }) {
  const { profile, session } = useAuth();
  const myId = session?.user.id ?? null;

  const [data, setData] = useState<{
    userId: string | null;
    rides: Ride[];
    needs: RideNeed[];
    members: Record<string, Member>;
  }>({ userId: null, rides: [], needs: [], members: {} });
  const [location, setLocation] = useState<UserLocation>({
    status: 'locating',
    center: FALLBACK_CENTER,
  });
  const [testLocation, setTestLocationState] = useState<TestLocation | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const routes = useSyncExternalStore(subscribeRoutes, getRoutes, getRoutes);

  const setTestLocation = (loc: TestLocation | null) => {
    if (!__DEV__) return;
    testOverride = loc;
    setTestLocationState(loc);
  };
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Accepts waiting out their Undo window, one timer per seat request
  const acceptTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [accepting, setAccepting] = useState<Record<string, true>>({});

  const load = async (userId: string) => {
    const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
    const { data: rows, error } = await supabase
      .from('trips')
      .select(TRIP_SELECT)
      .gte('depart_at', since)
      .order('depart_at')
      .limit(500)
      .returns<TripRow[]>();
    if (error) {
      console.warn('Failed to load trips:', error.message);
      return;
    }
    setData({ userId, ...mapRows(rows ?? [], userId) });
  };
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  // Location + clock
  useEffect(() => {
    let active = true;
    locate().then((loc) => active && setLocation(loc));
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  // Load trips for the signed-in user and keep them live
  useEffect(() => {
    if (!myId) return;
    loadRef.current(myId);
    const scheduleRefresh = () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => loadRef.current(myId), 300);
    };
    const channel = supabase
      .channel('trips-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, scheduleRefresh)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'seat_requests' },
        scheduleRefresh,
      )
      .subscribe();
    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      supabase.removeChannel(channel);
    };
  }, [myId]);

  // Only show data that belongs to the current session
  const current = myId && data.userId === myId ? data : null;
  const rides = current?.rides ?? [];
  const needs = current?.needs ?? [];
  const members = current?.members ?? {};

  const refresh = async () => {
    if (myId) await load(myId);
  };
  const requestOf = (rideId: string, memberId: string) =>
    rides.find((r) => r.id === rideId)?.requests.find((q) => q.memberId === memberId);

  const insertTrip = async (row: Record<string, unknown>, what: string) => {
    const { data: created, error } = await supabase
      .from('trips')
      .insert(row)
      .select('id')
      .single<{ id: string }>();
    if (!ok(error, what)) return null;
    await refresh();
    return created?.id ?? null;
  };

  const tripFields = (input: NewNeedInput) => ({
    direction: input.direction,
    place: input.place,
    lat: input.spot.latitude,
    lng: input.spot.longitude,
    depart_at: input.departAt.toISOString(),
  });

  const shared = rides.filter(iShared);
  const kmShared = shared.reduce((sum, r) => sum + r.distanceKm, 0);
  const weekStart = startOfWeek(now);
  const weekEnd = weekStart + 7 * 86_400_000;
  const thisWeek = shared.filter((r) => {
    const t = new Date(r.departAt).getTime();
    return t >= weekStart && t < weekEnd;
  }).length;

  const value: RidesContextValue = {
    now,
    routes,
    location:
      __DEV__ && testLocation
        ? { status: 'ready', center: testLocation.coord, test: true }
        : location,
    testLocation,
    setTestLocation,
    profile,
    loading: Boolean(myId) && !current,
    rides,
    needs,
    members,
    memberName: (id) => (id === ME ? (profile?.name ?? 'You') : (members[id]?.name ?? 'Member')),
    getRide: (id) => rides.find((r) => r.id === id),
    refresh,

    requestSeat: async (rideId, pickup) => {
      const { error } = await supabase.rpc('request_seat', {
        p_trip: rideId,
        p_place: pickup.place,
        p_lat: pickup.spot.latitude,
        p_lng: pickup.spot.longitude,
      });
      if (ok(error, 'request a seat')) await refresh();
    },
    cancelMyRequest: async (rideId) => {
      if (!myId) return;
      const { error } = await supabase
        .from('seat_requests')
        .delete()
        .eq('trip_id', rideId)
        .eq('rider_id', myId);
      if (ok(error, 'cancel your seat')) await refresh();
    },
    acceptRequest: async (rideId, memberId) => {
      const req = requestOf(rideId, memberId);
      if (!req) return;
      const { error } = await supabase.rpc('accept_seat_request', { p_request: req.id });
      if (ok(error, 'accept this request')) await refresh();
    },
    declineRequest: async (rideId, memberId) => {
      const req = requestOf(rideId, memberId);
      if (!req) return;
      const { error } = await supabase.from('seat_requests').delete().eq('id', req.id);
      if (ok(error, 'decline this request')) await refresh();
    },
    acceptWithUndo: (rideId, memberIds) => {
      const ids = memberIds.map((m) => requestOf(rideId, m)?.id).filter((x): x is string => !!x);
      if (!ids.length) return;
      setAccepting((a) => ({ ...a, ...Object.fromEntries(ids.map((id) => [id, true] as const)) }));
      // Each request gets its own timer, so accepting one person never cancels another
      for (const id of ids) {
        clearTimeout(acceptTimers.current.get(id));
        const timer = setTimeout(async () => {
          acceptTimers.current.delete(id);
          const { error } = await supabase.rpc('accept_seat_request', { p_request: id });
          ok(error, 'accept this request');
          await refresh();
          setAccepting((a) => {
            const next = { ...a };
            delete next[id];
            return next;
          });
        }, UNDO_MS);
        acceptTimers.current.set(id, timer);
      }
    },
    undoAccept: (rideId, memberIds) => {
      const ids = memberIds.map((m) => requestOf(rideId, m)?.id).filter((x): x is string => !!x);
      for (const id of ids) {
        clearTimeout(acceptTimers.current.get(id));
        acceptTimers.current.delete(id);
      }
      setAccepting((a) =>
        Object.fromEntries(Object.entries(a).filter(([id]) => !ids.includes(id))),
      );
    },
    accepting,
    myPickup: (direction) => {
      const need = needs
        .filter((n) => isMyNeed(n) && n.direction === direction && !isPast(n, now))
        .sort((a, b) => a.departAt.localeCompare(b.departAt))[0];
      if (need) return { place: need.place, spot: need.spot };
      const here =
        __DEV__ && testLocation ? testLocation.coord : location.fallback ? null : location.center;
      if (here)
        return {
          place: __DEV__ && testLocation ? testLocation.name : nearbyName(here),
          spot: here,
        };
      const usual = usualCoord(profile);
      return usual && profile ? { place: profile.routeFrom, spot: usual } : null;
    },
    ridesTogether: (memberId) =>
      rides.filter(
        (r) =>
          isPast(r, now) &&
          iShared(r) &&
          (r.driver.id === memberId ||
            r.requests.some((q) => q.memberId === memberId && q.status === 'accepted')),
      ).length,
    offerRide: (input) =>
      insertTrip(
        {
          kind: 'offer',
          ...tripFields(input),
          seats_total: input.seatsTotal,
          repeat_weekly: input.repeatWeekly,
          notes: input.notes ?? null,
          notice_min: input.noticeMin,
          max_extra_min: input.maxExtraMin,
        },
        'post your ride',
      ),
    cancelRide: async (rideId) => {
      // With riders: mark it cancelled so they can see what happened. Without: just delete it.
      const hasRiders = Boolean(rides.find((r) => r.id === rideId)?.requests.length);
      const { error } = hasRiders
        ? await supabase
            .from('trips')
            .update({ cancelled_at: new Date().toISOString() })
            .eq('id', rideId)
        : await supabase.from('trips').delete().eq('id', rideId);
      if (ok(error, 'cancel this ride')) await refresh();
    },
    moveRide: async (rideId, place, spot) => {
      const { error } = await supabase
        .from('trips')
        .update({ place, lat: spot.latitude, lng: spot.longitude })
        .eq('id', rideId);
      if (!ok(error, 'move your ride')) return false;
      await refresh();
      return true;
    },
    thankDriver: async (rideId) => {
      const req = requestOf(rideId, ME);
      if (!req) return;
      const { error } = await supabase.rpc('thank_driver', { p_request: req.id });
      if (ok(error, 'send your thanks')) await refresh();
    },
    postNeed: (input) => insertTrip({ kind: 'request', ...tripFields(input) }, 'post your request'),
    cancelNeed: async (needId) => {
      const { error } = await supabase.from('trips').delete().eq('id', needId);
      if (ok(error, 'cancel your request')) await refresh();
    },
    offerLift: async (needId, start) => {
      const { data: rideId, error } = await supabase.rpc('offer_lift', {
        p_request_trip: needId,
        ...(start
          ? { p_place: start.place, p_lat: start.spot.latitude, p_lng: start.spot.longitude }
          : {}),
      });
      if (!ok(error, 'offer this lift')) return null;
      await refresh();
      return (rideId as string | null) ?? null;
    },

    stats: {
      tripsShared: shared.length,
      kmShared,
      co2SavedKg: Math.round(kmShared * CO2_KG_PER_KM * 10) / 10,
      thisWeek,
    },
  };

  return <RidesContext value={value}>{children}</RidesContext>;
}

export function useRides() {
  const ctx = use(RidesContext);
  if (!ctx) throw new Error('useRides must be used inside <RidesProvider>');
  return ctx;
}
