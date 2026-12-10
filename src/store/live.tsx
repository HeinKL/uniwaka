import * as Location from 'expo-location';
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';

import type { Coord } from '@/data/types';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { getTestLocation, ME, useRides } from '@/store/rides';
import { notify } from '@/utils/notify';

/** A position older than this means the driver's app is closed or offline. */
export const STALE_MS = 2 * 60_000;
/** The driver's phone sends its position at most this often. */
const SEND_EVERY_MS = 8_000;

export type LiveTrip = {
  tripId: string;
  /** Where the car is */
  spot: Coord;
  /** Direction of travel in degrees from north, when known */
  heading: number | null;
  /** Riders picked up (to Unitec) or dropped off (from Unitec); `ME` for me */
  doneRiders: string[];
  startedAt: string;
  updatedAt: string;
};

type LiveRow = {
  trip_id: string;
  lat: number;
  lng: number;
  heading: number | null;
  done_riders: string[];
  started_at: string;
  updated_at: string;
};

type LiveContextValue = {
  /** The live trip for a ride, if its driver is sharing (fresh or not: check `isFresh`) */
  liveTrip: (tripId: string) => LiveTrip | undefined;
  /** The ride I'm driving and sharing right now, if any */
  sharing: string | null;
  /** My phone's latest position while sharing */
  myPosition: Coord | null;
  /** Start sharing my position for a ride I drive; false if location isn't allowed */
  startTrip: (tripId: string) => Promise<boolean>;
  /** Stop sharing and remove the live trip (this ride's, even if sharing already stopped) */
  /** Stop sharing. `finished`: the trip is done (marks the ride finished, so it can't restart). */
  endTrip: (tripId: string, finished?: boolean) => Promise<void>;
  /** Mark a rider picked up / dropped off (or undo); `memberId` as in the ride's requests */
  setDone: (tripId: string, memberId: string, done: boolean) => void;
};

const LiveContext = createContext<LiveContextValue | null>(null);

export const isFresh = (l: LiveTrip | undefined, now: number) =>
  Boolean(l && now - new Date(l.updatedAt).getTime() < STALE_MS);

/**
 * Live trips: while a driver has their trip open, their phone shares its position and who's
 * been picked up, so the riders they accepted can follow the car (migration 0009; only the
 * driver and accepted riders can read it). Positions are sent only while the app is open.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { refresh: refreshRides } = useRides();
  const myId = session?.user.id ?? null;
  // Sharing belongs to one sign-in: signing out (or in as someone else) must not leave a trip
  // looking shared after its location watch has stopped
  const signIn = session ? `${session.user.id}|${session.user.last_sign_in_at ?? ''}` : null;
  const [rows, setRows] = useState<{ userId: string | null; trips: Record<string, LiveTrip> }>({
    userId: null,
    trips: {},
  });
  const [sharing, setSharing] = useState<{ tripId: string; signIn: string } | null>(null);
  const [myPosition, setMyPosition] = useState<Coord | null>(null);
  const watch = useRef<Location.LocationSubscription | null>(null);
  const simulate = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSent = useRef(0);
  const done = useRef<string[]>([]);
  const sharingRef = useRef<string | null>(null);

  const toTrip = (r: LiveRow, userId: string): LiveTrip => ({
    tripId: r.trip_id,
    spot: { latitude: r.lat, longitude: r.lng },
    heading: r.heading,
    doneRiders: (r.done_riders ?? []).map((id) => (id === userId ? ME : id)),
    startedAt: r.started_at,
    updatedAt: r.updated_at,
  });

  // Load the live trips I may follow, and keep them live
  useEffect(() => {
    if (!myId) return;
    let active = true;
    supabase
      .from('trip_live')
      .select('*')
      .returns<LiveRow[]>()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) return console.warn('Failed to load live trips:', error.message);
        setRows({
          userId: myId,
          trips: Object.fromEntries((data ?? []).map((r) => [r.trip_id, toTrip(r, myId)])),
        });
      });
    const channel = supabase
      .channel('trip-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_live' }, (p) => {
        setRows((cur) => {
          const trips = { ...(cur.userId === myId ? cur.trips : {}) };
          if (p.eventType === 'DELETE') delete trips[(p.old as { trip_id: string }).trip_id];
          else {
            const r = p.new as LiveRow;
            trips[r.trip_id] = toTrip(r, myId);
          }
          return { userId: myId, trips };
        });
      })
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [myId]);

  const stopWatching = () => {
    watch.current?.remove();
    watch.current = null;
    if (simulate.current) clearInterval(simulate.current);
    simulate.current = null;
    sharingRef.current = null;
    setSharing(null);
    setMyPosition(null);
  };

  // Signing out stops the location watch (and `sharing` reads as null below)
  useEffect(() => {
    if (myId) return;
    watch.current?.remove();
    watch.current = null;
    if (simulate.current) clearInterval(simulate.current);
    simulate.current = null;
    sharingRef.current = null;
  }, [myId]);

  const send = async (tripId: string, pos: Location.LocationObject | Coord, force = false) => {
    if (!force && Date.now() - lastSent.current < SEND_EVERY_MS) return;
    lastSent.current = Date.now();
    const coords = 'coords' in pos ? pos.coords : pos;
    const heading =
      'coords' in pos && pos.coords.heading != null && pos.coords.heading >= 0
        ? pos.coords.heading
        : null;
    const { error } = await supabase.from('trip_live').upsert({
      trip_id: tripId,
      lat: coords.latitude,
      lng: coords.longitude,
      heading,
      done_riders: done.current,
      updated_at: new Date().toISOString(),
    });
    if (error && sharingRef.current === tripId) {
      // Usually the trip's time window has passed, or the ride was cancelled
      stopWatching();
      notify('Trip sharing stopped', error.message);
    }
  };

  const current = myId && rows.userId === myId ? rows.trips : {};

  const value: LiveContextValue = {
    liveTrip: (tripId) => current[tripId],
    sharing: sharing && sharing.signIn === signIn ? sharing.tripId : null,
    myPosition: sharing && sharing.signIn === signIn ? myPosition : null,
    startTrip: async (tripId) => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) {
        notify(
          'Location is off',
          'Allow location for Uniwaka so your riders can see where you are and you get directions.',
        );
        return false;
      }
      watch.current?.remove();
      // Resuming keeps who's already been picked up
      done.current = current[tripId]?.doneRiders.map((id) => (id === ME ? (myId ?? id) : id)) ?? [];
      sharingRef.current = tripId;
      if (signIn) setSharing({ tripId, signIn });
      lastSent.current = 0;
      // Dev builds with a 🧪 test location: the car sits there instead of following GPS, so
      // trips can be tried (and screenshotted) without sharing where the phone really is
      const test = getTestLocation();
      if (test) {
        setMyPosition(test.coord);
        send(tripId, test.coord, true);
        simulate.current = setInterval(() => {
          if (sharingRef.current === tripId) send(tripId, test.coord, true);
        }, SEND_EVERY_MS);
        return true;
      }
      watch.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 15, timeInterval: 4000 },
        (pos) => {
          setMyPosition({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
          if (sharingRef.current === tripId) send(tripId, pos);
        },
      );
      return true;
    },
    endTrip: async (tripId, finished) => {
      stopWatching();
      const { error } = await supabase.from('trip_live').delete().eq('trip_id', tripId);
      if (error) notify('Couldn’t end the trip', error.message);
      if (finished) {
        const { error: e } = await supabase
          .from('trips')
          .update({ finished_at: new Date().toISOString() })
          .eq('id', tripId);
        if (e) notify('Couldn’t finish the trip', e.message);
        else await refreshRides();
      }
    },
    setDone: (tripId, memberId, isDone) => {
      done.current = isDone
        ? [...new Set([...done.current, memberId])]
        : done.current.filter((id) => id !== memberId);
      // Show it straight away, and tell the riders now rather than at the next position
      setRows((cur) => {
        const t = cur.trips[tripId];
        if (!t) return cur;
        return {
          ...cur,
          trips: { ...cur.trips, [tripId]: { ...t, doneRiders: [...done.current] } },
        };
      });
      if (myPosition) send(tripId, myPosition, true);
    },
  };

  return <LiveContext value={value}>{children}</LiveContext>;
}

export function useLive() {
  const ctx = use(LiveContext);
  if (!ctx) throw new Error('useLive must be used inside LiveProvider');
  return ctx;
}
