import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ChatButton } from '@/components/chat';
import { PickupAddress } from '@/components/pickup-address';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { CAMPUS } from '@/data/campus';
import type { Coord, Ride } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { isFresh, useLive } from '@/store/live';
import { ME, useRides } from '@/store/rides';
import { formatTime } from '@/utils/format';
import { distanceKm } from '@/utils/geo';
import { fetchDirections, type Directions, type RouteTable } from '@/utils/routing';
import { acceptedStops, BE_EARLY_MIN, planRide, routeEnds } from '@/utils/timing';

/** A trip can be started this long before the driver has to leave (time for pickup chats)… */
const START_BEFORE_MIN = 60;
/** …and stays open this long after the planned arrival. */
const OPEN_AFTER_MIN = 60;
/** Within this distance the car counts as at a stop. */
const AT_STOP_KM = 0.15;

const first = (name: string) => name.split(' ')[0];
const t = (d: Date) => formatTime(d.toISOString());

/** Whether my ride can be started now (from an hour before leaving until an hour after arriving). */
export function tripDue(routes: RouteTable, ride: Ride, now: number) {
  if (ride.cancelled) return false;
  const plan = planRide(routes, ride, acceptedStops(ride));
  return (
    now >= plan.leaveAt.getTime() - START_BEFORE_MIN * 60_000 &&
    now <= plan.arriveAt.getTime() + OPEN_AFTER_MIN * 60_000
  );
}

/**
 * Directions shared between everything showing the same trip (Home's card and the trip screen),
 * so the same route is fetched once: one request per start (to ~10 m) and target per minute.
 */
const shared = new Map<string, { at: number; p: Promise<Directions> }>();
function sharedDirections(from: Coord, to: Coord, key: string) {
  const hit = shared.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = fetchDirections(from, to);
  shared.set(key, { at: Date.now(), p });
  p.catch(() => shared.delete(key));
  return p;
}

/**
 * Road directions from a moving point, fetched again only after moving about 200 m, when the
 * target changes, or every minute (so the public routing server isn't flooded).
 */
function useDirections(from: Coord | null, to: Coord) {
  const [dir, setDir] = useState<Directions | null>(null);
  const last = useRef<{ from: Coord; to: string; at: number } | null>(null);
  const toKey = `${to.latitude.toFixed(5)},${to.longitude.toFixed(5)}`;
  const fromKey = from ? `${from.latitude.toFixed(4)},${from.longitude.toFixed(4)}` : '';

  useEffect(() => {
    if (!from) return;
    const prev = last.current;
    const due =
      !prev ||
      prev.to !== toKey ||
      distanceKm(prev.from, from) > 0.2 ||
      Date.now() - prev.at > 60_000;
    if (!due) return;
    last.current = { from, to: toKey, at: Date.now() };
    let active = true;
    sharedDirections(from, to, `${fromKey}>${toKey}`)
      .then((d) => active && setDir(d))
      .catch(() => {
        // Keep the last directions; try again on the next move
        last.current = null;
      });
    return () => {
      active = false;
    };
    // Re-run when the point moves (rounded) or the target changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromKey, toKey]);

  return dir;
}

const metres = (m: number) =>
  m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;

function Steps({ dir }: { dir: Directions | null }) {
  const theme = useTheme();
  if (!dir) return null;
  return (
    <View style={[styles.steps, { borderColor: theme.border }]}>
      {dir.steps.slice(0, 4).map((s, i) => (
        <View key={i} style={styles.step}>
          <ThemedText style={styles.arrow}>{s.icon}</ThemedText>
          <ThemedText type={i === 0 ? 'smallBold' : 'small'} style={{ flex: 1 }}>
            {s.text}
          </ThemedText>
          {s.metres > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {metres(s.metres)}
            </ThemedText>
          ) : null}
        </View>
      ))}
      <ThemedText type="small" themeColor="textSecondary">
        No live traffic. For spoken directions, use Directions to open your maps app.
      </ThemedText>
    </View>
  );
}

/**
 * The driver's trip, shown on Home (there's no separate trip screen): the next stop with minutes
 * and distance, its address with Directions, "✓ … is in the car", the next turns, who's been
 * picked up (with Undo), Message and End trip. The route is drawn on Home's map. The screen
 * stays on while this is showing.
 */
export function DriverTripCard({ ride }: { ride: Ride }) {
  useKeepAwake();
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const { routes, memberName } = useRides();
  const { myPosition, liveTrip, setDone, endTrip } = useLive();
  const toCampus = ride.direction === 'toCampus';
  const plan = planRide(routes, ride, acceptedStops(ride));
  const done = liveTrip(ride.id)?.doneRiders ?? [];
  const [, end] = routeEnds(ride);
  const next = plan.stops.find((st) => !done.includes(st.memberId));
  const dir = useDirections(myPosition, next?.spot ?? end);
  const eta = dir ? ` · ${Math.max(1, Math.round(dir.min))} min · ${dir.km.toFixed(1)} km` : '';
  const atStop = next && myPosition && distanceKm(myPosition, next.spot) < AT_STOP_KM;
  const arrived = !next && myPosition && distanceKm(myPosition, end) < AT_STOP_KM;
  return (
    <View style={[styles.homeCard, { backgroundColor: theme.background }]}>
      <ScrollView style={{ maxHeight: height * 0.48 }} contentContainerStyle={styles.homeBody}>
        {!myPosition ? (
          <ThemedText type="small" themeColor="textSecondary">
            Finding your location…
          </ThemedText>
        ) : null}
        <ThemedText type="small" themeColor="textSecondary">
          {arrived ? 'You’ve arrived' : next ? `Next${eta}` : `Last stop${eta}`}
        </ThemedText>
        {next ? (
          <>
            <ThemedText type="smallBold">
              {toCampus ? 'Pick up' : 'Drop off'} {first(memberName(next.memberId))} · planned{' '}
              {t(next.at)}
            </ThemedText>
            <PickupAddress place={next.place} spot={next.spot} />
            <Button
              label={
                toCampus
                  ? `✓ ${first(memberName(next.memberId))} is in the car`
                  : `✓ Dropped off ${first(memberName(next.memberId))}`
              }
              variant={atStop ? 'primary' : 'secondary'}
              onPress={() => setDone(ride.id, next.memberId, true)}
            />
          </>
        ) : (
          <PickupAddress place={toCampus ? CAMPUS.fullName : ride.place} spot={end} />
        )}
        {arrived ? null : <Steps dir={dir} />}
        {plan.stops
          .filter((st) => done.includes(st.memberId))
          .map((st) => (
            <View key={st.memberId} style={styles.doneRow}>
              <ThemedText type="small" style={{ flex: 1 }}>
                ✓ {first(memberName(st.memberId))} {toCampus ? 'picked up' : 'dropped off'}
              </ThemedText>
              <Pressable onPress={() => setDone(ride.id, st.memberId, false)} hitSlop={8}>
                <ThemedText type="small" themeColor="primary">
                  Undo
                </ThemedText>
              </Pressable>
            </View>
          ))}
        <ChatButton ride={ride} />
        <Button
          variant={arrived ? 'primary' : 'danger'}
          label={arrived ? 'Finish trip' : 'End trip'}
          onPress={() => endTrip(ride.id)}
        />
      </ScrollView>
    </View>
  );
}

/**
 * A rider's trip, shown on Home: how far away the car is (or that they're on board), when to be
 * at the spot, a note if the driver's position has paused, and Message. The car and its route
 * are on Home's map.
 */
export function RiderTripCard({ ride }: { ride: Ride }) {
  const theme = useTheme();
  const { routes, now } = useRides();
  const { liveTrip } = useLive();
  const live = liveTrip(ride.id);
  const fresh = isFresh(live, now);
  const toCampus = ride.direction === 'toCampus';
  const mine = planRide(routes, ride, acceptedStops(ride)).stops.find((st) => st.memberId === ME);
  const done = live?.doneRiders.includes(ME) ?? false;
  const [, end] = routeEnds(ride);
  const driver = first(ride.driver.name);
  const target = !done && mine ? mine.spot : toCampus ? end : (mine?.spot ?? end);
  const dir = useDirections(live?.spot ?? null, target);
  const mins = dir ? Math.max(1, Math.round(dir.min)) : null;
  const ago = live ? Math.round((now - new Date(live.updatedAt).getTime()) / 60_000) : 0;
  const headline = done
    ? toCampus
      ? `On board · arriving ${CAMPUS.name}${mins ? ` in about ${mins} min` : ''}`
      : `Dropped off at ${mine?.place ?? ride.place}`
    : `${driver} is ${mins ? `${mins} min away` : 'on the way'}`;
  return (
    <View style={[styles.homeCard, styles.homeBody, { backgroundColor: theme.background }]}>
      <ThemedText type="smallBold" style={styles.headline}>
        {headline}
      </ThemedText>
      {live && !fresh ? (
        <ThemedText type="small" themeColor="danger">
          Last seen {ago} min ago: {driver}’s app may be closed. Message them if you’re unsure.
        </ThemedText>
      ) : null}
      {mine && !done && toCampus ? (
        <ThemedText type="small" themeColor="textSecondary">
          Be at {mine.place} by {t(new Date(mine.at.getTime() - BE_EARLY_MIN * 60_000))} · planned
          pickup {t(mine.at)}. {driver} taps “in the car” when you’re picked up.
        </ThemedText>
      ) : null}
      <ChatButton ride={ride} />
    </View>
  );
}

const styles = StyleSheet.create({
  homeCard: {
    width: '100%',
    maxWidth: MaxContentWidth,
    borderRadius: 18,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
  homeBody: { padding: Spacing.three, gap: Spacing.two },
  headline: { fontSize: 17 },
  fill: { flex: 1 },
  map: { flex: 1, minHeight: 260 },
  close: {
    position: 'absolute',
    left: Spacing.three,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    boxShadow: '0 2px 10px rgba(0,0,0,0.2)',
  },
  sheet: { flexGrow: 0, maxHeight: '58%' },
  sheetBody: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.three,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { fontSize: 20, lineHeight: 26, fontWeight: 700 },
  card: { borderRadius: 16, padding: Spacing.three, gap: Spacing.two },
  steps: { gap: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two },
  step: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  arrow: { width: 24, textAlign: 'center', fontSize: 18 },
  doneList: { gap: Spacing.one },
  doneRow: { flexDirection: 'row', alignItems: 'center' },
});
