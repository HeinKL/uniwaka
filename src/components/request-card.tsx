import { AppIcon, IconText } from '@/components/app-icon';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, Chip } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { routeOf } from '@/data/campus';
import type { Ride } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { seatsLeft, useRides } from '@/store/rides';
import { formatDay, formatTime, formatTripTime } from '@/utils/format';
import { mins, pendingInfo, planRide, type PendingInfo, type RidePlan } from '@/utils/timing';

type Props = {
  ride: Ride;
  /** Show the ride's day, time and route above the requests */
  withRide?: boolean;
  /** Show only the first request, with a link to the rest (Home banner) */
  compact?: boolean;
  /** Also list requests past the cutoff, with "Accept anyway" (ride detail) */
  showExpired?: boolean;
  /** Show only this member's request (tapped on the map) */
  only?: string;
};

const t = (d: Date) => formatTime(d.toISOString());

/** "You'd leave 8:34 (was 8:40)" or "Home about 5:12 (was 5:06)". */
function newTimes(ride: Ride, base: RidePlan, plan: RidePlan) {
  return ride.direction === 'toCampus'
    ? `You’d leave ${t(plan.leaveAt)} (was ${t(base.leaveAt)})`
    : `Home about ${t(plan.arriveAt)} (was ${t(base.arriveAt)})`;
}

function together(n: number) {
  if (n === 0) return 'New to your rides';
  return `Rode with you ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}`;
}

/**
 * Seat requests on one of my rides, built for one-tap decisions: who, where, how much extra
 * time and the new leaving time, then Accept (with a few seconds to Undo) or "Not this time".
 * Requests past the ride's cutoff are left out unless `showExpired`.
 */
export function RequestCard({ ride, withRide, compact, showExpired, only }: Props) {
  const theme = useTheme();
  const {
    routes,
    now,
    accepting,
    acceptWithUndo,
    undoAccept,
    declineRequest,
    memberName,
    ridesTogether,
  } = useRides();
  const info = pendingInfo(routes, ride, now);
  const { base } = info;
  const pending = only ? info.pending.filter((p) => p.request.memberId === only) : info.pending;
  const fresh = pending.filter((p) => !p.expired);
  const expired = showExpired ? pending.filter((p) => p.expired) : [];
  const shown = compact ? fresh.slice(0, 1) : fresh;
  const left = seatsLeft(ride);
  const undoing = pending.some((p) => accepting[p.request.id]);

  if (!shown.length && !expired.length && !undoing) return null;

  // Accept everyone still waiting in one tap, when they all fit (seats and extra time)
  const all = fresh.filter((p) => !accepting[p.request.id]);
  const allPlan =
    all.length >= 2
      ? planRide(routes, ride, [...base.stops, ...all.flatMap((p) => (p.stop ? [p.stop] : []))])
      : null;
  const allFit =
    allPlan && all.length <= left && allPlan.extraMin <= ride.maxExtraMin + 0.5 ? allPlan : null;

  const row = (p: PendingInfo, late: boolean) => {
    const { request: q } = p;
    const first = memberName(q.memberId).split(' ')[0];
    const isAccepting = accepting[q.id];
    return (
      <View key={q.id} style={styles.request}>
        <View style={styles.who}>
          <Avatar name={memberName(q.memberId)} size={40} />
          <View style={styles.lines}>
            <ThemedText type="smallBold">{first} asks for a seat</ThemedText>
            {p.stop ? (
              <>
                <IconText icon="pin">
                  {ride.direction === 'toCampus' ? 'Pick up at' : 'Drop off at'} {p.stop.place}
                </IconText>
                <IconText icon="clock">
                  Adds {mins(p.addedMin)} min · {newTimes(ride, base, p.plan)}
                </IconText>
              </>
            ) : (
              <IconText icon="pin">Meets you at your spot</IconText>
            )}
            <ThemedText type="small" themeColor="textSecondary">
              {memberName(q.memberId)} · {together(ridesTogether(q.memberId))}
            </ThemedText>
            {p.overLimit ? (
              <ThemedText type="small" themeColor="danger">
                Over your {ride.maxExtraMin}-min limit for pickups
              </ThemedText>
            ) : null}
            {late ? (
              <ThemedText type="small" themeColor="danger">
                Asked after requests closed ({t(p.cutoff)})
              </ThemedText>
            ) : null}
          </View>
        </View>

        {isAccepting ? (
          <View style={[styles.done, { backgroundColor: theme.primarySoft }]}>
            <IconText icon="check" type="smallBold" themeColor="primary">
              {first} is joining
            </IconText>
            <Pressable
              accessibilityRole="button"
              onPress={() => undoAccept(ride.id, [q.memberId])}
              hitSlop={8}>
              <ThemedText type="smallBold" themeColor="primary">
                Undo
              </ThemedText>
            </Pressable>
          </View>
        ) : (
          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              <Button
                label={
                  left > 0 ? (late ? 'Yes, anyway' : `Yes, pick up ${first}`) : 'No seats left'
                }
                disabled={left <= 0}
                onPress={() => acceptWithUndo(ride.id, [q.memberId])}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => declineRequest(ride.id, q.memberId)}
              hitSlop={8}
              style={styles.decline}>
              <ThemedText type="small" themeColor="textSecondary">
                Not this time
              </ThemedText>
            </Pressable>
          </View>
        )}
      </View>
    );
  };

  // Rows waiting out their Undo window stay visible even after the list is filtered
  const undoRows = pending.filter((p) => accepting[p.request.id] && !shown.includes(p));

  return (
    <Card style={styles.card}>
      {withRide || compact ? (
        <View>
          <IconText icon="car" type="smallBold" themeColor={compact ? 'primary' : 'text'}>
            Your ride · {formatDay(ride.departAt)} · {formatTripTime(ride)}
          </IconText>
          <ThemedText type="small" themeColor="textSecondary">
            {routeOf(ride).from} → {routeOf(ride).to}
          </ThemedText>
        </View>
      ) : null}
      {[...undoRows, ...shown].map((p) => row(p, false))}
      {expired.map((p) => row(p, true))}

      {allFit && !compact ? (
        <Chip
          label={`Accept ${all.length === 2 ? 'both' : `all ${all.length}`} (+${mins(
            allFit.totalMin - base.totalMin,
          )} min${ride.direction === 'toCampus' ? `, leave ${t(allFit.leaveAt)}` : ''})`}
          selected
          onPress={() =>
            acceptWithUndo(
              ride.id,
              all.map((p) => p.request.memberId),
            )
          }
        />
      ) : null}

      {compact && fresh.length > 1 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/ride/[id]', params: { id: ride.id } })}>
          <View style={styles.moreLink}>
            <ThemedText type="smallBold" themeColor="primary">
              +{fresh.length - 1} more request{fresh.length - 1 === 1 ? '' : 's'}
            </ThemedText>
            <AppIcon name="next" size={18} themeColor="primary" />
          </View>
        </Pressable>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  moreLink: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  card: {
    gap: Spacing.three,
  },
  request: {
    gap: Spacing.two,
  },
  who: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  lines: {
    flex: 1,
    gap: 2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  decline: {
    paddingVertical: Spacing.two,
  },
  done: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderRadius: 12,
  },
});
