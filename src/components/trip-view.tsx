import { AppIcon, IconText, type AppIconName } from '@/components/app-icon';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { ChatSheet } from '@/components/chat';
import { directionsUrl } from '@/components/pickup-address';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Badge, Button } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { CAMPUS } from '@/data/campus';
import type { Coord, Ride } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/store/chat';
import { isFresh, useLive } from '@/store/live';
import { ME, useRides } from '@/store/rides';
import { formatTime } from '@/utils/format';
import { distanceKm } from '@/utils/geo';
import { fetchDirections, type Directions, type RouteTable } from '@/utils/routing';
import { streetAddress } from '@/utils/place-search';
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
  if (ride.cancelled || ride.finished) return false;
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

/** Where the driver's trip stands: the next stop (or the end), and directions to it. */
function useDriverLeg(ride: Ride) {
  const { routes } = useRides();
  const { myPosition, liveTrip } = useLive();
  const plan = planRide(routes, ride, acceptedStops(ride));
  const done = liveTrip(ride.id)?.doneRiders ?? [];
  const [, end] = routeEnds(ride);
  const next = plan.stops.find((st) => !done.includes(st.memberId));
  const dir = useDirections(myPosition, next?.spot ?? end);
  return { plan, done, end, next, dir, myPosition };
}

/** A street address for a point (looked up once), or null while unknown. */
function useAddress(spot: Coord) {
  const [address, setAddress] = useState<string | null>(null);
  const key = `${spot.latitude},${spot.longitude}`;
  useEffect(() => {
    let active = true;
    streetAddress(spot).then((a) => active && setAddress(a));
    return () => {
      active = false;
    };
    // Only when the point changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return address;
}

/** Round icon button for the trip sheet (message, navigate). */
function RoundButton({
  icon,
  label,
  badge = 0,
  onPress,
}: {
  icon: AppIconName;
  label: string;
  badge?: number;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.round,
        { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
      ]}>
      <AppIcon name={icon} size={22} />
      <Badge count={badge} style={styles.roundBadge} />
    </Pressable>
  );
}

/** A chat bubble as a round button with the unread count, opening the ride's chat. */
function MessageButton({ ride, who }: { ride: Ride; who: string }) {
  const { unreadCount } = useChat();
  const [open, setOpen] = useState(false);
  return (
    <>
      <RoundButton
        icon="chat"
        label={`Message ${who}`}
        badge={unreadCount(ride.id)}
        onPress={() => setOpen(true)}
      />
      {open ? <ChatSheet ride={ride} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * The driver's turn-by-turn banner at the top of Home during a trip, like a navigation app:
 * the next turn large (arrow, distance, road), then the one after.
 */
export function NavBanner({ ride }: { ride: Ride }) {
  const { dir, next, myPosition } = useDriverLeg(ride);
  const steps = dir?.steps.filter((s) => s.text !== 'Arrive') ?? [];
  const now = steps[0];
  const then = steps[1];
  return (
    <View style={styles.nav}>
      {!myPosition || !now ? (
        <ThemedText style={styles.navText}>
          {myPosition ? 'Finding the route…' : 'Finding your location…'}
        </ThemedText>
      ) : (
        <View style={styles.navRow}>
          <View style={styles.navArrow}>
            <AppIcon name={now.icon} size={40} color="#ffffff" strokeWidth={2.5} />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.navDistance}>{metres(now.metres)}</ThemedText>
            <ThemedText style={styles.navText} numberOfLines={2}>
              {now.text}
            </ThemedText>
            {then ? (
              <View style={styles.navThenRow}>
                <ThemedText style={styles.navThen}>Then</ThemedText>
                <AppIcon name={then.icon} size={16} color="#BFDDF8" />
                <ThemedText style={[styles.navThen, styles.navThenText]} numberOfLines={1}>
                  {then.text}
                </ThemedText>
              </View>
            ) : (
              <ThemedText style={styles.navThen} numberOfLines={1}>
                Then arrive at {next ? next.place : 'your destination'}
              </ThemedText>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * The driver's trip sheet at the bottom of Home: who's next (avatar, minutes, distance, place and
 * street address), Message and Navigate, then one big action for the moment: "Picked up …" at a
 * pickup, "Finish trip" at the end. Keeps the screen awake while it's showing.
 */
export function DriverTripSheet({ ride }: { ride: Ride }) {
  useKeepAwake();
  const theme = useTheme();
  const { memberName } = useRides();
  const { setDone, endTrip } = useLive();
  const { plan, done, end, next, dir, myPosition } = useDriverLeg(ride);
  const toCampus = ride.direction === 'toCampus';
  const target = next?.spot ?? end;
  const address = useAddress(target);
  const name = next ? first(memberName(next.memberId)) : '';
  const place = next ? next.place : toCampus ? CAMPUS.fullName : ride.place;
  const eta = dir ? `${Math.max(1, Math.round(dir.min))} min · ${dir.km.toFixed(1)} km` : '…';
  const atTarget = myPosition && distanceKm(myPosition, target) < AT_STOP_KM;
  const lastDone = [...plan.stops].reverse().find((st) => done.includes(st.memberId));
  return (
    <View style={[styles.sheet, { backgroundColor: theme.background }]}>
      <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />
      <View style={styles.who}>
        {next ? (
          <Avatar name={memberName(next.memberId)} size={48} />
        ) : (
          <View style={[styles.endIcon, { backgroundColor: theme.primarySoft }]}>
            <AppIcon name={toCampus ? 'campus' : 'flag'} size={22} themeColor="primary" />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <ThemedText style={styles.title} numberOfLines={2}>
            {next
              ? `${toCampus ? 'Pick up' : 'Drop off'} ${name}`
              : `Drive to ${toCampus ? CAMPUS.name : ride.place}`}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {eta} · {next ? place : 'last stop'}
          </ThemedText>
          {address && address !== place ? (
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {address}
            </ThemedText>
          ) : null}
        </View>
        <MessageButton ride={ride} who="your riders" />
        <RoundButton
          icon="navigate"
          label={`Navigate to ${address ?? place} in your maps app`}
          onPress={() => Linking.openURL(directionsUrl(target))}
        />
      </View>
      {next ? (
        <Button
          label={toCampus ? `${name} is in the car` : `Dropped off ${name}`}
          variant={atTarget ? 'primary' : 'secondary'}
          onPress={() => setDone(ride.id, next.memberId, true)}
        />
      ) : (
        <Button
          label="Finish trip"
          variant={atTarget ? 'primary' : 'secondary'}
          onPress={() => endTrip(ride.id, true)}
        />
      )}
      <View style={styles.links}>
        {next ? (
          <Pressable accessibilityRole="button" onPress={() => endTrip(ride.id)} hitSlop={8}>
            <ThemedText type="small" themeColor="danger">
              End trip
            </ThemedText>
          </Pressable>
        ) : (
          <View />
        )}
        {lastDone ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setDone(ride.id, lastDone.memberId, false)}
            hitSlop={8}>
            <ThemedText type="small" themeColor="primary">
              Undo “{toCampus ? 'picked up' : 'dropped off'} {first(memberName(lastDone.memberId))}”
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The rider's floating pill at the top of Home during a trip: when and where to be picked up. */
export function RiderTripPill({ ride }: { ride: Ride }) {
  const theme = useTheme();
  const { routes } = useRides();
  const { liveTrip } = useLive();
  const mine = planRide(routes, ride, acceptedStops(ride)).stops.find((st) => st.memberId === ME);
  const onBoard = liveTrip(ride.id)?.doneRiders.includes(ME);
  const toCampus = ride.direction === 'toCampus';
  const text = onBoard
    ? `Arriving ${toCampus ? CAMPUS.name : (mine?.place ?? ride.place)} about ${t(new Date(ride.departAt))}`
    : mine
      ? `${toCampus ? 'Pickup' : 'Drop-off'} ~${t(mine.at)} · ${mine.place}`
      : `${t(new Date(ride.departAt))} · ${ride.place}`;
  return (
    <View style={[styles.pill, { backgroundColor: theme.background }]}>
      <IconText icon={onBoard ? 'campus' : 'clock'} type="smallBold" numberOfLines={1}>
        {text}
      </IconText>
    </View>
  );
}

/**
 * The rider's trip sheet at the bottom of Home: a big status ("Test is 5 min away", "Test is
 * here", "On the way to Unitec"), when to be at the spot, trip progress, and the driver with
 * Message. Warns when the driver's position has paused.
 */
export function RiderTripSheet({ ride }: { ride: Ride }) {
  const theme = useTheme();
  const { routes, now } = useRides();
  const { liveTrip } = useLive();
  const live = liveTrip(ride.id);
  const fresh = isFresh(live, now);
  const toCampus = ride.direction === 'toCampus';
  const mine = planRide(routes, ride, acceptedStops(ride)).stops.find((st) => st.memberId === ME);
  const onBoard = live?.doneRiders.includes(ME) ?? false;
  const [, end] = routeEnds(ride);
  const driver = first(ride.driver.name);
  const target = !onBoard && mine ? mine.spot : toCampus ? end : (mine?.spot ?? end);
  const dir = useDirections(live?.spot ?? null, target);
  const mins = dir ? Math.max(1, Math.round(dir.min)) : null;
  const here = !onBoard && live && mine && distanceKm(live.spot, mine.spot) < AT_STOP_KM;
  const ago = live ? Math.round((now - new Date(live.updatedAt).getTime()) / 60_000) : 0;
  const status = onBoard
    ? toCampus
      ? `On the way to ${CAMPUS.name}`
      : `On the way to ${mine?.place ?? ride.place}`
    : here
      ? `${driver} is here`
      : 'Your neighbour’s on the way';
  const sub = onBoard
    ? mins
      ? `Arriving in about ${mins} min`
      : 'Enjoy the ride'
    : [
        here ? '' : `${driver} is ${mins ? `${mins} min away` : 'on the way'}`,
        mine && toCampus
          ? `be at ${mine.place} by ${t(new Date(mine.at.getTime() - BE_EARLY_MIN * 60_000))}`
          : `meet ${driver} at ${CAMPUS.name}`,
      ]
        .filter(Boolean)
        .join(' · ')
        .replace(/^./, (c) => c.toUpperCase());
  const stops = toCampus ? ['Pickup', CAMPUS.name] : [CAMPUS.name, 'Drop-off'];
  return (
    <View style={[styles.sheet, { backgroundColor: theme.background }]}>
      <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />
      <ThemedText style={styles.status}>{status}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {sub}
      </ThemedText>
      {live && !fresh ? (
        <ThemedText type="small" themeColor="danger">
          Last seen {ago} min ago: {driver}’s app may be closed. Message them if you’re unsure.
        </ThemedText>
      ) : null}
      {/* Progress: pickup, then the destination */}
      <View style={styles.progress}>
        <View style={[styles.dot, { backgroundColor: theme.accepted }]} />
        <ThemedText type="small" style={onBoard ? { color: theme.textSecondary } : undefined}>
          {stops[0]}
        </ThemedText>
        <View
          style={[styles.track, { backgroundColor: onBoard ? theme.accepted : theme.border }]}
        />
        <View
          style={[
            styles.dot,
            {
              backgroundColor: onBoard ? theme.accepted : theme.background,
              borderColor: theme.accepted,
            },
          ]}
        />
        <ThemedText type="small">{stops[1]}</ThemedText>
      </View>
      <View style={[styles.who, styles.driverRow, { borderTopColor: theme.border }]}>
        <Avatar name={ride.driver.name} size={44} />
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {ride.driver.name}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {ride.driver.neighborhood ? `${ride.driver.neighborhood} · ` : ''}
            {ride.driver.ridesGiven} ride{ride.driver.ridesGiven === 1 ? '' : 's'} given
          </ThemedText>
        </View>
        <MessageButton ride={ride} who={driver} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    width: '100%',
    maxWidth: MaxContentWidth,
    backgroundColor: '#0A4F8F',
    borderRadius: 18,
    padding: Spacing.three,
    boxShadow: '0 6px 20px rgba(0,0,0,0.3)',
  },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  navArrow: { width: 44, alignItems: 'center' },
  navDistance: { color: '#ffffff', fontSize: 26, lineHeight: 30, fontWeight: 800 },
  navText: { color: '#ffffff', fontSize: 17, lineHeight: 22, fontWeight: 600 },
  navThen: { color: '#BFDDF8', fontSize: 14, lineHeight: 19 },
  navThenRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  navThenText: { flexShrink: 1 },
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    borderRadius: 22,
    padding: Spacing.three,
    paddingTop: Spacing.two,
    gap: Spacing.two,
    boxShadow: '0 -4px 24px rgba(0,0,0,0.2)',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 4 },
  who: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  endIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 19, lineHeight: 24, fontWeight: 700 },
  status: { fontSize: 22, lineHeight: 28, fontWeight: 800 },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBadge: { top: -4, right: -4 },
  links: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pill: {
    alignSelf: 'center',
    maxWidth: '100%',
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
  progress: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 4 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: 'transparent' },
  track: { flex: 1, height: 3, borderRadius: 2 },
  driverRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two },
});
