import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ChatButton } from '@/components/chat';
import { PickupAddress } from '@/components/pickup-address';
import { tripDue } from '@/components/trip-view';
import { ReportSheet, type ReportPerson } from '@/components/report-sheet';
import { RequestCard } from '@/components/request-card';
import { riderLook, RouteLine } from '@/components/ride-card';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, Icon, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { CAMPUS, DIRECTION_LABEL, meetingPoint, routeOf } from '@/data/campus';
import { CO2_KG_PER_KM } from '@/data/places';
import { useTheme } from '@/hooks/use-theme';
import { useLive } from '@/store/live';
import { setMode } from '@/store/mode';
import { isMyRide, isPast, ME, myRequest, riderStatus, seatsLeft, useRides } from '@/store/rides';
import { formatDay, formatTime, formatTripTime } from '@/utils/format';
import {
  acceptedStops,
  BE_EARLY_MIN,
  canJoin,
  mins,
  planRide,
  requestCutoff,
  type RidePlan,
} from '@/utils/timing';

const t = (d: Date) => formatTime(d.toISOString());
const minus = (d: Date, m: number) => new Date(d.getTime() - m * 60_000);

export default function RideDetailScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    getRide,
    now,
    memberName,
    requestSeat,
    cancelMyRequest,
    cancelRide,
    thankDriver,
    myPickup,
    routes,
  } = useRides();
  const ride = getRide(id);
  const [reporting, setReporting] = useState(false);
  const { sharing, liveTrip, startTrip } = useLive();

  if (!ride) {
    return (
      <Screen withTabBar={false}>
        <Card style={{ alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.four }}>
          <ThemedText type="smallBold">This ride is no longer available</ThemedText>
          <Button variant="secondary" label="Back home" onPress={() => router.navigate('/')} />
        </Card>
      </Screen>
    );
  }

  const mine = isMyRide(ride);
  const req = myRequest(ride);
  const left = seatsLeft(ride);
  const past = isPast(ride, now);
  const driverFirst = ride.driver.name.split(' ')[0];
  // Others on this ride (never you): the driver, and riders who asked or were accepted
  const reportPeople: ReportPerson[] = [
    ...(mine ? [] : [{ id: ride.driver.id, name: ride.driver.name, role: 'driver' }]),
    ...ride.requests
      .filter((q) => q.memberId !== ME)
      .map((q) => ({ id: q.memberId, name: memberName(q.memberId), role: 'rider' })),
  ].filter((p) => p.id !== ME);
  const riders = ride.requests.filter((q) => q.status === 'accepted');
  const pending = ride.requests.filter((q) => q.status === 'pending');
  const plan = planRide(routes, ride, acceptedStops(ride));
  const toCampus = ride.direction === 'toCampus';
  // My rider status, for the badge and colours (not shown on my own rides)
  const status = mine
    ? null
    : riderStatus(routes, ride, now, {
        memberId: ME,
        ...(req?.pickup ?? myPickup(ride.direction) ?? { place: ride.place, spot: ride.spot }),
      });
  const look = status ? riderLook(status, theme, { seatsLeft: left }) : null;

  // Rider: where I'd be picked up (or dropped off), and whether I can still join
  const mySpot = myPickup(ride.direction) ?? { place: ride.place, spot: ride.spot };
  const myStop = plan.stops.find((s) => s.memberId === ME);
  const join = canJoin(routes, ride, { memberId: ME, ...(req?.pickup ?? mySpot) }, now, left);
  const myAt = myStop?.at ?? (join.ok ? join.stop?.at : undefined);

  return (
    <Screen withTabBar={false}>
      <Card>
        <ThemedText style={styles.when}>
          {formatDay(ride.departAt)} · {formatTripTime(ride)}
        </ThemedText>
        {look ? (
          <View style={[styles.statusBadge, { backgroundColor: look.badge.bg }]}>
            <ThemedText type="small" style={{ color: look.badge.fg, fontWeight: 700 }}>
              {status === 'closed' && !req ? 'Requests closed' : look.label}
            </ThemedText>
          </View>
        ) : null}
        <RouteLine {...routeOf(ride)} color={look ? look.accent : theme.primary} />
        <View style={styles.metaRow}>
          <Meta
            icon={{ ios: 'graduationcap.fill', android: 'school', web: 'school' }}
            text={DIRECTION_LABEL[ride.direction]}
          />
          {!past && !ride.cancelled ? (
            <Meta
              icon={{ ios: 'clock.fill', android: 'schedule', web: 'schedule' }}
              text={`New requests close ${t(requestCutoff(ride, plan))}`}
            />
          ) : null}
          <Meta
            icon={{ ios: 'person.2.fill', android: 'group', web: 'group' }}
            text={`${left} of ${ride.seatsTotal} seats free`}
          />
          {ride.repeatWeekly ? (
            <Meta
              icon={{ ios: 'repeat', android: 'repeat', web: 'repeat' }}
              text="Repeats weekly"
            />
          ) : null}
          <Meta
            icon={{ ios: 'leaf.fill', android: 'eco', web: 'eco' }}
            text={`Saves ~${(ride.distanceKm * CO2_KG_PER_KM).toFixed(1)} kg CO₂ per rider`}
          />
        </View>
      </Card>

      {!mine && (
        <>
          <SectionLabel>Driver</SectionLabel>
          <Card style={styles.person}>
            <Avatar name={ride.driver.name} size={48} />
            <View style={{ flex: 1 }}>
              <ThemedText type="smallBold">{ride.driver.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {[
                  ride.driver.neighborhood,
                  `${ride.driver.ridesGiven} ride${ride.driver.ridesGiven === 1 ? '' : 's'} offered`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </ThemedText>
            </View>
          </Card>
        </>
      )}

      {mine && !past && (
        <>
          <SectionLabel>Your plan</SectionLabel>
          <Timeline ride={ride} plan={plan} name={memberName} />
          {plan.stops.length > 0 ? (
            <>
              <SectionLabel>{toCampus ? 'Pickups' : 'Drop-offs'}</SectionLabel>
              {/* Only accepted riders are in the plan, so their full address is shown */}
              <Card style={styles.timeline}>
                {plan.stops.map((s) => (
                  <View key={s.memberId} style={styles.stop}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {memberName(s.memberId)} · {t(s.at)}
                    </ThemedText>
                    <PickupAddress place={s.place} spot={s.spot} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </>
      )}

      {mine && pending.length > 0 && !past && (
        <>
          <SectionLabel>Requests</SectionLabel>
          <RequestCard ride={ride} showExpired />
        </>
      )}

      <SectionLabel>{`Riders (${riders.length})`}</SectionLabel>
      {riders.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {mine ? 'No riders yet — requests will appear above.' : 'Be the first to join.'}
        </ThemedText>
      ) : (
        <View style={styles.riders}>
          {riders.map((q) => (
            <View key={q.memberId} style={styles.rider}>
              <Avatar name={memberName(q.memberId)} size={36} />
              <ThemedText type="small">
                {q.memberId === ME ? 'You' : memberName(q.memberId).split(' ')[0]}
              </ThemedText>
            </View>
          ))}
        </View>
      )}

      {ride.notes ? (
        <>
          <SectionLabel>Note</SectionLabel>
          <Card>
            <ThemedText type="small">{ride.notes}</ThemedText>
          </Card>
        </>
      ) : null}

      <Card style={[styles.free, { backgroundColor: theme.primarySoft }]}>
        <Icon name={{ ios: 'heart.fill', android: 'favorite', web: 'favorite' }} color="primary" />
        <ThemedText type="small" style={{ flex: 1 }}>
          Free ride — Uniwaka is a non-profit community. Just say thanks!
        </ThemedText>
      </Card>

      <View style={styles.actions}>
        {/* Matched driver and riders can talk here (shows only once someone is accepted) */}
        <ChatButton ride={ride} />
        {/* The trip itself: the driver starts it; an accepted rider follows the car */}
        {!ride.cancelled && mine && (sharing === ride.id || tripDue(routes, ride, now)) ? (
          <Button
            label={sharing === ride.id ? '🧭 Show the trip on Home' : '▶ Start trip'}
            onPress={async () => {
              // The trip runs on Home: start sharing (if needed), then go there in Driver view
              if (sharing !== ride.id && !(await startTrip(ride.id))) return;
              setMode('driving');
              router.navigate('/');
            }}
          />
        ) : null}
        {!ride.cancelled &&
        !mine &&
        req?.status === 'accepted' &&
        (liveTrip(ride.id) || tripDue(routes, ride, now)) ? (
          <Button
            label={`🚗 Follow ${driverFirst} on Home`}
            onPress={() => {
              setMode('riding');
              router.navigate('/');
            }}
          />
        ) : null}
        {ride.cancelled ? (
          <>
            <ThemedText type="smallBold" themeColor="danger" style={styles.center}>
              {driverFirst} cancelled this ride, so you won’t be picked up. Sorry about that.
            </ThemedText>
            <Button label="Find another ride" onPress={() => router.navigate('/')} />
            <Button
              variant="secondary"
              label="Remove from my trips"
              onPress={async () => {
                await cancelMyRequest(ride.id);
                router.back();
              }}
            />
          </>
        ) : past ? (
          !mine && req?.status === 'accepted' ? (
            <Button
              variant="secondary"
              label={ride.thanked ? `Thanked ${driverFirst} ✓` : `Say thanks to ${driverFirst}`}
              disabled={ride.thanked}
              onPress={() => thankDriver(ride.id)}
            />
          ) : (
            <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
              This trip has already happened.
            </ThemedText>
          )
        ) : mine ? (
          <Button
            variant="danger"
            label="Cancel this ride"
            onPress={() => {
              cancelRide(ride.id);
              router.back();
            }}
          />
        ) : req?.status === 'pending' ? (
          <>
            {!join.ok && join.reason === 'closed' ? (
              <ThemedText type="smallBold" themeColor="danger" style={styles.center}>
                This ride closed before {driverFirst} confirmed. Try another ride.
              </ThemedText>
            ) : (
              <ThemedText type="smallBold" style={[styles.center, { color: theme.rider }]}>
                Request sent · waiting for {driverFirst} to accept…
                {myAt && req.pickup
                  ? `\n${toCampus ? 'Pickup' : 'Drop-off'} would be about ${t(myAt)} at ${req.pickup.place}`
                  : ''}
              </ThemedText>
            )}
            <Button
              variant="danger"
              label="Withdraw request"
              onPress={() => cancelMyRequest(ride.id)}
            />
          </>
        ) : req?.status === 'accepted' ? (
          <>
            <ThemedText type="smallBold" style={[styles.center, { color: theme.rider }]}>
              {myStop && toCampus
                ? `You’re riding with ${driverFirst}! Pickup about ${t(myStop.at)} at ${myStop.place}. Be there by ${t(minus(myStop.at, BE_EARLY_MIN))}.`
                : myStop
                  ? `You’re riding with ${driverFirst}! Meet at ${CAMPUS.name} at ${t(new Date(ride.departAt))}; drop-off about ${t(myStop.at)} at ${myStop.place}.`
                  : `You’re riding with ${driverFirst}! Meet at ${meetingPoint(ride)}.`}
            </ThemedText>
            <Button
              variant="danger"
              label="Cancel my seat"
              onPress={() => cancelMyRequest(ride.id)}
            />
          </>
        ) : (
          <>
            <ThemedText
              type="small"
              themeColor={join.ok ? 'textSecondary' : 'danger'}
              style={styles.center}>
              {join.ok
                ? `${toCampus ? 'Pickup' : 'Drop-off'} about ${t(join.stop?.at ?? new Date(ride.departAt))} at ${mySpot.place} · requests close ${t(join.cutoff)}`
                : join.reason === 'closed'
                  ? `Requests closed at ${t(join.cutoff)}, so ${driverFirst} isn’t asked at the last minute.`
                  : join.reason === 'too-far'
                    ? `Picking you up at ${mySpot.place} would add ${mins(join.plan.extraMin)} min; ${driverFirst} allows up to ${ride.maxExtraMin}.`
                    : 'Every seat is taken.'}
            </ThemedText>
            <Button
              label={
                join.ok
                  ? 'Request a seat'
                  : join.reason === 'closed'
                    ? 'Requests closed'
                    : join.reason === 'too-far'
                      ? `Too far off ${driverFirst}’s way`
                      : 'Ride is full'
              }
              disabled={!join.ok}
              onPress={() => requestSeat(ride.id, mySpot)}
            />
          </>
        )}
      </View>

      {reportPeople.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setReporting(true)}
          hitSlop={8}
          style={styles.report}>
          <ThemedText type="small" themeColor="textSecondary">
            Report a problem
          </ThemedText>
        </Pressable>
      ) : null}
      {reporting ? (
        <ReportSheet tripId={ride.id} people={reportPeople} onClose={() => setReporting(false)} />
      ) : null}
    </Screen>
  );
}

/** The driver's plan: when to leave, each pickup or drop-off, and the arrival. */
function Timeline({
  ride,
  plan,
  name,
}: {
  ride: { direction: 'toCampus' | 'fromCampus'; place: string; departAt: string };
  plan: RidePlan;
  name: (id: string) => string;
}) {
  const toCampus = ride.direction === 'toCampus';
  const extra = mins(plan.extraMin);
  const rows: [string, string, boolean?][] = toCampus
    ? [
        [
          `Leave ${ride.place}${extra ? ` (${extra} min earlier for pickups)` : ''}`,
          t(plan.leaveAt),
          true,
        ],
        ...plan.stops.map((s): [string, string] => [
          `Pick up ${name(s.memberId).split(' ')[0]} · ${s.place}`,
          t(s.at),
        ]),
        [`Arrive ${CAMPUS.name}`, t(plan.arriveAt), true],
      ]
    : [
        [`Leave ${CAMPUS.name}`, t(plan.leaveAt), true],
        ...plan.stops.map((s): [string, string] => [
          `Drop off ${name(s.memberId).split(' ')[0]} · ${s.place}`,
          t(s.at),
        ]),
        [`Get to ${ride.place}${extra ? ` (${extra} min later)` : ''}`, t(plan.arriveAt), true],
      ];
  return (
    <Card style={styles.timeline}>
      {rows.map(([label, time, bold]) => (
        <View key={label} style={styles.timeRow}>
          <ThemedText type={bold ? 'smallBold' : 'small'} style={{ flex: 1 }}>
            {label}
          </ThemedText>
          <ThemedText type={bold ? 'smallBold' : 'small'}>{time}</ThemedText>
        </View>
      ))}
      <ThemedText type="small" themeColor="textSecondary">
        Estimated from road routes, with extra time at weekday rush hours. Riders are asked to be at
        their spot {BE_EARLY_MIN} min early.
      </ThemedText>
    </Card>
  );
}

function Meta({ icon, text }: { icon: ComponentProps<typeof Icon>['name']; text: string }) {
  return (
    <View style={styles.meta}>
      <Icon name={icon} size={14} />
      <ThemedText type="small" themeColor="textSecondary">
        {text}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  when: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: 700,
  },
  metaRow: {
    gap: Spacing.one,
    marginTop: Spacing.one,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  report: {
    alignSelf: 'center',
    paddingVertical: Spacing.two,
  },
  riders: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  rider: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  free: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  actions: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  center: {
    textAlign: 'center',
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
    borderRadius: 999,
  },
  timeline: {
    gap: Spacing.two,
  },
  stop: {
    gap: Spacing.one,
  },
  timeRow: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
});
