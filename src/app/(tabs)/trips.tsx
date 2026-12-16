import { IconText } from '@/components/app-icon';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';

import { RequestCard } from '@/components/request-card';
import { RideCard } from '@/components/ride-card';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, IconCircle, PillButton, ProgressBar, Row, Tag } from '@/components/ui';
import { WeekStrip } from '@/components/week-strip';
import { Spacing } from '@/constants/theme';
import { routeOf } from '@/data/campus';
import { WEEKLY_GOAL } from '@/data/places';
import { useTheme } from '@/hooks/use-theme';
import type { Ride, RideNeed } from '@/data/types';
import {
  acceptedCount,
  iShared,
  isMyNeed,
  isMyRide,
  isPast,
  myRequest,
  seatsLeft,
  startOfWeek,
  useRides,
} from '@/store/rides';
import { formatDay, formatTime, formatTripTime } from '@/utils/format';
import { useMode } from '@/store/mode';
import { freshPending } from '@/utils/timing';

type Tab = 'upcoming' | 'requests' | 'past';

const byDate = (a: Ride, b: Ride) => a.departAt.localeCompare(b.departAt);

/** The week strip goes back over the loaded history (30 days) and one week ahead. */
const MIN_WEEK = -4;
const MAX_WEEK = 1;

const sameDay = (iso: string, day: Date) => new Date(iso).toDateString() === day.toDateString();
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export default function TripsScreen() {
  const { rides, needs, now, stats, thankDriver, routes } = useRides();
  const theme = useTheme();
  const [mode] = useMode();
  const driving = mode === 'driving';
  const [tabState, setTab] = useState<Tab>('upcoming');
  // Requests are about my rides, so riders don't get that tab
  const tab: Tab = !driving && tabState === 'requests' ? 'upcoming' : tabState;
  const askMode = driving ? 'offer' : 'need';
  const post = () => router.push({ pathname: '/offer', params: { mode: askMode } });
  const [weekOffset, setWeekOffset] = useState(0);
  const [dayIndex, setDayIndex] = useState<number | null>(null);

  // This mode's trips: rides I drive (Driver) or seats I've asked for (Rider)
  const involved = rides.filter((r) => (driving ? isMyRide(r) : !isMyRide(r) && myRequest(r)));
  const upcoming = involved.filter((r) => !isPast(r, now)).sort(byDate);
  const myNeeds = driving ? [] : needs.filter((n) => isMyNeed(n) && !isPast(n, now));
  const filling = upcoming.find((r) => isMyRide(r) && seatsLeft(r) > 0);
  const past = involved
    .filter((r) => isPast(r, now) && iShared(r))
    .sort(byDate)
    .reverse();
  // Requests still waiting for a decision (ones past the ride's cutoff drop out)
  const withRequests = rides
    .filter((r) => isMyRide(r) && !isPast(r, now) && freshPending(routes, r, now).length > 0)
    .sort(byDate);
  // Week strip: Monday–Sunday of the chosen week
  const today = new Date(now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfWeek(now));
    d.setDate(d.getDate() + weekOffset * 7 + i);
    return d;
  });
  const myRides = rides.filter(isMyRide);
  const myAllNeeds = driving ? [] : needs.filter(isMyNeed);
  // Weekly rides aren't stored per week, so show them on the same weekday in later weeks
  // (from today on), unless you've already posted a ride that day in that direction.
  const repeatsOn = (day: Date) =>
    !driving || midnight(day) < midnight(today)
      ? []
      : myRides.filter(
          (r) =>
            r.repeatWeekly &&
            new Date(r.departAt).getDay() === day.getDay() &&
            midnight(day) > midnight(new Date(r.departAt)) &&
            !myRides.some((o) => o.direction === r.direction && sameDay(o.departAt, day)),
        );
  const marks = (day: Date) => ({
    driving: driving ? myRides.filter((r) => sameDay(r.departAt, day)).length : 0,
    riding:
      involved.filter((r) => !isMyRide(r) && sameDay(r.departAt, day)).length +
      myAllNeeds.filter((n) => sameDay(n.departAt, day)).length,
    repeats: repeatsOn(day).length,
  });
  const selectedDay = dayIndex === null ? null : days[dayIndex];
  const dayRides = selectedDay
    ? involved.filter((r) => sameDay(r.departAt, selectedDay)).sort(byDate)
    : [];
  const dayNeeds = selectedDay ? myAllNeeds.filter((n) => sameDay(n.departAt, selectedDay)) : [];
  const dayRepeats = selectedDay ? repeatsOn(selectedDay) : [];

  const requestCount = withRequests.reduce((n, r) => n + freshPending(routes, r, now).length, 0);

  return (
    <Screen
      modeSwitch
      title="Trips"
      headerRight={<PillButton label={driving ? '+ Offer' : '+ Ask'} onPress={post} />}>
      <View style={styles.tabs}>
        <Chip label="Upcoming" selected={tab === 'upcoming'} onPress={() => setTab('upcoming')} />
        {driving ? (
          <Chip
            label={requestCount ? `Requests (${requestCount})` : 'Requests'}
            selected={tab === 'requests'}
            onPress={() => setTab('requests')}
          />
        ) : null}
        <Chip label="Past" selected={tab === 'past'} onPress={() => setTab('past')} />
      </View>

      {tab === 'upcoming' && upcoming[0] ? <NextTrip ride={upcoming[0]} /> : null}

      {tab === 'upcoming' && (
        <WeekStrip
          days={days}
          today={today}
          marks={marks}
          selected={dayIndex}
          onSelect={setDayIndex}
          offset={weekOffset}
          onOffset={(o) => {
            setWeekOffset(o);
            setDayIndex(null);
          }}
          minOffset={MIN_WEEK}
          maxOffset={MAX_WEEK}
          goal={weekOffset === 0 ? { done: stats.thisWeek, target: WEEKLY_GOAL } : undefined}
          legend={driving ? ['driving', 'repeats'] : ['riding']}
        />
      )}

      {tab === 'upcoming' && selectedDay ? (
        <>
          <ThemedText type="smallBold" themeColor="textSecondary">
            {selectedDay.toLocaleDateString('en-NZ', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </ThemedText>
          {dayNeeds.map((n) => (
            <NeedCard key={n.id} need={n} />
          ))}
          {dayRides.map((ride) => (
            <RideCard key={ride.id} ride={ride} />
          ))}
          {dayRepeats.map((ride) => (
            <View key={`repeat-${ride.id}`} style={styles.pastItem}>
              <IconText icon="repeat" themeColor="textSecondary">
                Your weekly ride, posted for {formatDay(ride.departAt)}
              </IconText>
              <RideCard ride={ride} />
            </View>
          ))}
          {dayNeeds.length + dayRides.length + dayRepeats.length === 0 ? (
            <Empty
              title="Nothing on this day"
              body={
                driving
                  ? 'Offer a seat and neighbours on your way can join.'
                  : 'Find a seat with a neighbour driving your way, or ask for a lift.'
              }
              action={driving ? 'Offer a ride' : 'Ask for a lift'}
              onAction={post}
            />
          ) : null}
        </>
      ) : null}

      {tab === 'upcoming' && !selectedDay && filling ? <SeatsFilling ride={filling} /> : null}
      {tab === 'upcoming' && !selectedDay && myNeeds.map((n) => <NeedCard key={n.id} need={n} />)}
      {tab === 'upcoming' &&
        !selectedDay &&
        (upcoming.length === 0 && myNeeds.length === 0 ? (
          <Empty
            title={driving ? 'No rides offered yet' : 'No upcoming trips'}
            body={
              driving
                ? 'Offer a seat on your way to or from Unitec. Neighbours on your route can join.'
                : 'Find a seat with a neighbour already driving your way.'
            }
            action={driving ? 'Offer a ride' : 'Find a ride'}
            onAction={driving ? post : () => router.navigate('/')}
          />
        ) : (
          upcoming.map((ride) => <RideCard key={ride.id} ride={ride} />)
        ))}

      {tab === 'requests' &&
        (withRequests.length === 0 ? (
          <Empty
            title="No requests right now"
            body="When neighbours ask to join your rides, you’ll approve them here."
            action="Offer a ride"
            onAction={post}
          />
        ) : (
          withRequests.map((ride) => <RequestsCard key={ride.id} ride={ride} />)
        ))}

      {tab === 'past' &&
        (past.length === 0 ? (
          <Empty
            title="No past trips yet"
            body={
              driving
                ? 'Rides you’ve shared with neighbours will show up here.'
                : 'Rides you’ve taken with neighbours will show up here.'
            }
          />
        ) : (
          <View>
            {past.map((ride, i) => {
              const { from, to } = routeOf(ride);
              const mine = isMyRide(ride);
              const first = ride.driver.name.split(' ')[0];
              return (
                <Row
                  key={ride.id}
                  first={i === 0}
                  left={<IconCircle icon="car" />}
                  title={`${from} → ${to}`}
                  subtitle={`${formatDay(ride.departAt)} · ${mine ? 'you drove' : `with ${first}`}`}
                  onPress={() => router.push({ pathname: '/ride/[id]', params: { id: ride.id } })}
                  right={
                    mine ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          router.push({
                            pathname: '/offer',
                            params: {
                              direction: ride.direction,
                              place: ride.place,
                              lat: String(ride.spot.latitude),
                              lng: String(ride.spot.longitude),
                              time: new Date(ride.departAt).toTimeString().slice(0, 5),
                              seats: String(ride.seatsTotal),
                              weekly: ride.repeatWeekly ? '1' : '0',
                            },
                          })
                        }>
                        <Tag label="Post again" />
                      </Pressable>
                    ) : ride.thanked ? (
                      <IconText icon="check" themeColor="textSecondary">
                        Thanked
                      </IconText>
                    ) : (
                      <Pressable accessibilityRole="button" onPress={() => thankDriver(ride.id)}>
                        <Tag label="Say thanks" bg={theme.primary} fg={theme.primaryText} />
                      </Pressable>
                    )
                  }
                />
              );
            })}
          </View>
        ))}
    </Screen>
  );
}

function NeedCard({ need }: { need: RideNeed }) {
  const { cancelNeed } = useRides();
  const theme = useTheme();
  return (
    // Dashed rider blue: an open request, not a confirmed seat yet
    <Card style={{ borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.rider }}>
      <IconText icon="rider" type="smallBold">
        Looking for a lift · {formatDay(need.departAt)} · {formatTripTime(need)}
      </IconText>
      <ThemedText type="small" themeColor="textSecondary">
        {routeOf(need).from} → {routeOf(need).to}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Nearby drivers can see your request on the map.
      </ThemedText>
      <Button variant="danger" label="Cancel request" onPress={() => cancelNeed(need.id)} />
    </Card>
  );
}

/** Retention hook: an unfinished "seats filled" bar with a nudge to share. */
function SeatsFilling({ ride }: { ride: Ride }) {
  const filled = acceptedCount(ride);
  const left = seatsLeft(ride);
  const share = async () => {
    try {
      await Share.share({
        message: `I'm driving ${routeOf(ride).from} → ${routeOf(ride).to} on ${formatDay(ride.departAt)}, ${ride.direction === 'toCampus' ? 'arriving' : 'leaving'} at ${formatTime(ride.departAt)}. Free seat on Uniwaka — join me!`,
      });
    } catch {
      // Sharing unavailable (e.g. some browsers) — nothing else to do.
    }
  };
  return (
    <Card>
      <View style={styles.fillHeader}>
        <ThemedText type="heading">Your ride · {formatDay(ride.departAt)}</ThemedText>
        <ThemedText type="smallBold" themeColor="primary">
          {filled} / {ride.seatsTotal} seats filled
        </ThemedText>
      </View>
      <ProgressBar value={filled} max={ride.seatsTotal} />
      <ThemedText type="small" themeColor="textSecondary">
        {left} seat{left === 1 ? '' : 's'} still empty. Share it with neighbours heading the same
        way.
      </ThemedText>
      <Button variant="secondary" label="Share ride" onPress={share} />
    </Card>
  );
}

/** One-tap decisions for the requests on one of my rides. */
function RequestsCard({ ride }: { ride: Ride }) {
  return <RequestCard ride={ride} withRide />;
}

function Empty({
  title,
  body,
  action,
  onAction,
}: {
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <Card style={styles.empty}>
      <ThemedText type="heading">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
        {body}
      </ThemedText>
      {action && onAction ? <Button variant="secondary" label={action} onPress={onAction} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  next: { borderRadius: 20, padding: Spacing.three, gap: 4 },
  nextTitle: { fontSize: 22, lineHeight: 28, fontWeight: 800, letterSpacing: -0.2 },
  tabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.four,
  },
  fillHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  pastItem: {
    gap: Spacing.two,
  },
});

/** The next trip as one blue card at the top of Trips, like a boarding pass. */
function NextTrip({ ride }: { ride: Ride }) {
  const theme = useTheme();
  const mine = isMyRide(ride);
  const req = myRequest(ride);
  const { from, to } = routeOf(ride);
  const first = ride.driver.name.split(' ')[0];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/ride/[id]', params: { id: ride.id } })}
      style={({ pressed }) => [
        styles.next,
        { backgroundColor: theme.primary, opacity: pressed ? 0.85 : 1 },
      ]}>
      <ThemedText type="smallBold" style={{ color: theme.primarySoft }}>
        Next trip
      </ThemedText>
      <ThemedText style={[styles.nextTitle, { color: theme.primaryText }]}>
        {formatDay(ride.departAt)} · {formatTripTime(ride)}
      </ThemedText>
      <ThemedText type="small" style={{ color: theme.primaryText }}>
        {from} → {to} ·{' '}
        {mine
          ? `${ride.requests.filter((q) => q.status === 'accepted').length} of ${ride.seatsTotal} seats taken`
          : req?.status === 'accepted'
            ? `riding with ${first}`
            : `waiting for ${first}`}
      </ThemedText>
    </Pressable>
  );
}
