import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatButton } from '@/components/chat';
import { PickupAddress } from '@/components/pickup-address';
import { RidesMap } from '@/components/rides-map';
import type { MapPin } from '@/components/rides-map.types';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { CAMPUS } from '@/data/campus';
import type { Coord, Ride } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { isFresh, useLive } from '@/store/live';
import { ME, useRides } from '@/store/rides';
import { formatTime } from '@/utils/format';
import { boundsOf, distanceKm } from '@/utils/geo';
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

/** Full-screen shell for both trip views: map on top, details below. */
function TripShell({
  pins,
  route,
  fitTo,
  onClose,
  children,
}: {
  pins: MapPin[];
  route?: Coord[];
  fitTo: Coord[];
  onClose: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={[styles.fill, { backgroundColor: theme.background }]}>
        <View style={styles.map}>
          <RidesMap
            pins={pins}
            selectedId={null}
            onSelect={() => {}}
            route={route}
            fitTo={fitTo}
            padding={{ top: insets.top + 60, bottom: 40, left: 40, right: 40 }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to the app (the trip keeps going)"
            onPress={onClose}
            style={[
              styles.close,
              { top: insets.top + Spacing.two, backgroundColor: theme.background },
            ]}>
            <ThemedText type="smallBold">⌄ Minimise</ThemedText>
          </Pressable>
        </View>
        <ScrollView
          style={styles.sheet}
          contentContainerStyle={[
            styles.sheetBody,
            { paddingBottom: insets.bottom + Spacing.three },
          ]}>
          {children}
        </ScrollView>
      </GestureHandlerRootView>
    </Modal>
  );
}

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
 * The driver's trip, from "Start trip" to the end: the route to the next stop, live position,
 * who to pick up next (with their full address), turn-by-turn steps, and "Picked up ✓".
 * Opening it starts sharing the driver's position with their accepted riders; minimising keeps
 * sharing while the app is open; End trip stops it. The screen stays on while it's open.
 */
export function DriverTrip({ ride, onClose }: { ride: Ride; onClose: () => void }) {
  useKeepAwake();
  const theme = useTheme();
  const { routes, memberName } = useRides();
  const { sharing, myPosition, startTrip, endTrip, liveTrip, setDone } = useLive();

  // Opening the trip starts (or resumes) sharing
  useEffect(() => {
    if (sharing !== ride.id) startTrip(ride.id).then((ok) => !ok && onClose());
    // Only when the view opens for this ride
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride.id]);

  const toCampus = ride.direction === 'toCampus';
  const plan = planRide(routes, ride, acceptedStops(ride));
  const done = liveTrip(ride.id)?.doneRiders ?? [];
  const [, end] = routeEnds(ride);
  const next = plan.stops.find((s) => !done.includes(s.memberId));
  const target = next?.spot ?? end;
  const dir = useDirections(myPosition, target);
  const arrived = !next && myPosition && distanceKm(myPosition, end) < AT_STOP_KM;
  const atStop = next && myPosition && distanceKm(myPosition, next.spot) < AT_STOP_KM;
  const eta = dir ? `${Math.max(1, Math.round(dir.min))} min · ${dir.km.toFixed(1)} km` : '';

  const pins: MapPin[] = [
    ...plan.stops.map((s) => ({
      id: s.memberId,
      kind: 'rider' as const,
      coordinate: s.spot,
      mine: !done.includes(s.memberId),
      title: memberName(s.memberId),
    })),
    toCampus
      ? {
          id: 'campus',
          kind: 'campus' as const,
          coordinate: CAMPUS.coord,
          mine: false,
          title: CAMPUS.name,
        }
      : { id: 'end', kind: 'me' as const, coordinate: end, mine: true, title: ride.place },
    ...(myPosition
      ? [{ id: 'car', kind: 'driver' as const, coordinate: myPosition, mine: true, title: 'You' }]
      : []),
  ];

  return (
    <TripShell
      pins={pins}
      route={dir?.line}
      // The whole road route, which can bulge well outside the car-to-stop box
      fitTo={boundsOf([...(myPosition ? [myPosition] : []), target, ...(dir?.line ?? [])])}
      onClose={onClose}>
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <ThemedText style={styles.title}>🧭 Trip in progress</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {toCampus
              ? `Arrive ${CAMPUS.name} ${t(new Date(ride.departAt))}`
              : `Left ${CAMPUS.name} ${t(new Date(ride.departAt))}`}{' '}
            · your riders can see where you are
          </ThemedText>
        </View>
      </View>

      {!myPosition ? (
        <ThemedText type="small" themeColor="textSecondary">
          Finding your location…
        </ThemedText>
      ) : null}

      {next ? (
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="small" themeColor="textSecondary">
            Next {eta ? `· ${eta}` : ''}
          </ThemedText>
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
        </View>
      ) : (
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="small" themeColor="textSecondary">
            {arrived ? 'You’ve arrived' : `Last stop ${eta ? `· ${eta}` : ''}`}
          </ThemedText>
          <ThemedText type="smallBold">{toCampus ? CAMPUS.fullName : ride.place}</ThemedText>
          {arrived ? null : (
            <PickupAddress place={toCampus ? CAMPUS.name : ride.place} spot={end} />
          )}
        </View>
      )}

      {arrived ? null : <Steps dir={dir} />}

      {plan.stops.some((s) => done.includes(s.memberId)) ? (
        <View style={styles.doneList}>
          {plan.stops
            .filter((s) => done.includes(s.memberId))
            .map((s) => (
              <View key={s.memberId} style={styles.doneRow}>
                <ThemedText type="small" style={{ flex: 1 }}>
                  ✓ {first(memberName(s.memberId))} {toCampus ? 'picked up' : 'dropped off'}
                </ThemedText>
                <Pressable onPress={() => setDone(ride.id, s.memberId, false)} hitSlop={8}>
                  <ThemedText type="small" themeColor="primary">
                    Undo
                  </ThemedText>
                </Pressable>
              </View>
            ))}
        </View>
      ) : null}

      <ChatButton ride={ride} />
      <Button
        variant={arrived ? 'primary' : 'danger'}
        label={arrived ? 'Finish trip' : 'End trip'}
        onPress={() => {
          endTrip(ride.id);
          onClose();
        }}
      />
    </TripShell>
  );
}

/**
 * A rider following their driver during the trip: the car on the map, how far away it is,
 * when to be at the spot, then "On board" until arrival.
 */
export function RiderTrip({ ride, onClose }: { ride: Ride; onClose: () => void }) {
  const theme = useTheme();
  const { routes, now } = useRides();
  const { liveTrip } = useLive();
  const live = liveTrip(ride.id);
  const fresh = isFresh(live, now);
  const toCampus = ride.direction === 'toCampus';
  const plan = planRide(routes, ride, acceptedStops(ride));
  const mine = plan.stops.find((s) => s.memberId === ME);
  const done = live?.doneRiders.includes(ME) ?? false;
  const [, end] = routeEnds(ride);
  const driver = first(ride.driver.name);
  // Before pickup the car heads to me; once I'm in, it heads to the end (or my drop-off)
  const target = !done && mine ? mine.spot : toCampus ? end : (mine?.spot ?? end);
  const dir = useDirections(live?.spot ?? null, target);
  const mins = dir ? Math.max(1, Math.round(dir.min)) : null;
  const ago = live ? Math.round((now - new Date(live.updatedAt).getTime()) / 60_000) : 0;

  const headline = !live
    ? `${driver} hasn’t started the trip yet`
    : toCampus
      ? done
        ? `On board · arriving ${CAMPUS.name}${mins ? ` in about ${mins} min` : ''}`
        : `${driver} is on the way${mins ? ` · ${mins} min away` : ''}`
      : done
        ? `Dropped off at ${mine?.place ?? ride.place}`
        : `On the way to ${mine?.place ?? ride.place}${mins ? ` · about ${mins} min` : ''}`;

  const pins: MapPin[] = [
    ...(mine
      ? [{ id: 'mine', kind: 'me' as const, coordinate: mine.spot, mine: true, title: mine.place }]
      : []),
    ...(toCampus
      ? [
          {
            id: 'campus',
            kind: 'campus' as const,
            coordinate: CAMPUS.coord,
            mine: false,
            title: CAMPUS.name,
          },
        ]
      : []),
    ...(live
      ? [
          {
            id: 'car',
            kind: 'driver' as const,
            coordinate: live.spot,
            mine: false,
            title: driver,
            status: 'accepted' as const,
          },
        ]
      : []),
  ];

  return (
    <TripShell
      pins={pins}
      route={dir?.line}
      fitTo={boundsOf([...(live ? [live.spot] : []), target, ...(dir?.line ?? [])])}
      onClose={onClose}>
      <ThemedText style={styles.title}>{headline}</ThemedText>
      {live && !fresh ? (
        <ThemedText type="small" themeColor="danger">
          Last seen {ago} min ago: {driver}’s app may be closed. Message them if you’re unsure.
        </ThemedText>
      ) : null}
      {mine && !done && toCampus ? (
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">
            Be at {mine.place} by {t(new Date(mine.at.getTime() - BE_EARLY_MIN * 60_000))}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Planned pickup {t(mine.at)} · {driver} taps “in the car” when you’re picked up.
          </ThemedText>
        </View>
      ) : null}
      {!live ? (
        <ThemedText type="small" themeColor="textSecondary">
          You’ll see the car here once {driver} starts the trip in the app.
        </ThemedText>
      ) : null}
      <ChatButton ride={ride} />
      <Button variant="secondary" label="Close" onPress={onClose} />
    </TripShell>
  );
}

/** "Open trip ›" link on the Home cards. */
function OpenLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
      <ThemedText type="smallBold" themeColor="primary">
        {label} ›
      </ThemedText>
    </Pressable>
  );
}

/**
 * Home during the driver's trip: the next stop with minutes and distance, its address with
 * Directions, and "✓ … is in the car", so the common steps don't need the full trip screen.
 */
export function DriverTripCard({ ride, onOpen }: { ride: Ride; onOpen: () => void }) {
  const theme = useTheme();
  const { routes, memberName } = useRides();
  const { myPosition, liveTrip, setDone } = useLive();
  const toCampus = ride.direction === 'toCampus';
  const plan = planRide(routes, ride, acceptedStops(ride));
  const done = liveTrip(ride.id)?.doneRiders ?? [];
  const [, end] = routeEnds(ride);
  const next = plan.stops.find((st) => !done.includes(st.memberId));
  const dir = useDirections(myPosition, next?.spot ?? end);
  const eta = dir ? ` · ${Math.max(1, Math.round(dir.min))} min · ${dir.km.toFixed(1)} km` : '';
  const atStop = next && myPosition && distanceKm(myPosition, next.spot) < AT_STOP_KM;
  return (
    <View style={[styles.homeCard, { backgroundColor: theme.background }]}>
      <View style={styles.homeTop}>
        <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
          {next ? 'Next' : 'Last stop'}
          {eta}
        </ThemedText>
        <OpenLink label="Open trip" onPress={onOpen} />
      </View>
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
        <PickupAddress place={toCampus ? CAMPUS.name : ride.place} spot={end} />
      )}
    </View>
  );
}

/**
 * Home during a rider's trip: how far away the car is (or that they're on board), when to be at
 * the spot, and Message, matching the follow screen.
 */
export function RiderTripCard({ ride, onOpen }: { ride: Ride; onOpen: () => void }) {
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
    : fresh
      ? `${driver} is ${mins ? `${mins} min away` : 'on the way'}`
      : `${driver}’s position paused · last seen ${ago} min ago`;
  return (
    <View style={[styles.homeCard, { backgroundColor: theme.background }]}>
      <View style={styles.homeTop}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          {headline}
        </ThemedText>
        <OpenLink label="Open" onPress={onOpen} />
      </View>
      {mine && !done && toCampus ? (
        <ThemedText type="small" themeColor="textSecondary">
          Be at {mine.place} by {t(new Date(mine.at.getTime() - BE_EARLY_MIN * 60_000))}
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
    padding: Spacing.three,
    gap: Spacing.two,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
  homeTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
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
