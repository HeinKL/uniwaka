import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar, Card } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { routeOf } from '@/data/campus';
import type { Ride } from '@/data/types';
import { useSuburbs } from '@/hooks/use-suburbs';
import { useTheme } from '@/hooks/use-theme';
import {
  acceptedCount,
  isMyRide,
  myRequest,
  riderStatus,
  seatsLeft,
  useRides,
  type RiderStatus,
} from '@/store/rides';
import { formatDay, formatTripTime } from '@/utils/format';

export function RouteLine({
  from,
  to,
  color,
}: {
  from: string;
  to: string;
  /** Dot colour: brand blue (driving) by default, rider blue for trips I'm riding on */
  color?: string;
}) {
  const theme = useTheme();
  const c = color ?? theme.primary;
  return (
    <View style={styles.route}>
      <View style={styles.rail}>
        <View style={[styles.dot, { borderColor: c }]} />
        <View style={[styles.line, { backgroundColor: theme.border }]} />
        <View style={[styles.dot, { backgroundColor: c, borderColor: c }]} />
      </View>
      <View style={styles.stops}>
        <ThemedText numberOfLines={1}>{from}</ThemedText>
        <ThemedText numberOfLines={1}>{to}</ThemedText>
      </View>
    </View>
  );
}

type Theme = ReturnType<typeof useTheme>;

/**
 * Colours and label for a ride's rider status, used on ride cards, ride detail and notifications.
 * Rider blue gets stronger as the seat gets surer; grey once it's no longer possible.
 */
export function riderLook(status: RiderStatus, theme: Theme, opts: { seatsLeft?: number } = {}) {
  const grey = { bg: theme.backgroundSelected, fg: theme.textSecondary };
  // Each status has its own colour, shared with map pins: blue / yellow / teal / grey / red
  switch (status) {
    case 'available': {
      const n = opts.seatsLeft ?? 0;
      return {
        label: `${n} seat${n === 1 ? '' : 's'} left`,
        badge: { bg: theme.rider, fg: theme.riderText },
        card: { borderWidth: 1.5, borderColor: theme.rider },
        accent: theme.rider,
      };
    }
    case 'requested':
      return {
        label: 'Waiting…',
        badge: { bg: theme.requested, fg: theme.requestedText },
        card: {
          borderWidth: 1.5,
          borderColor: theme.requested,
          backgroundColor: theme.requestedSoft,
        },
        accent: theme.requested,
      };
    case 'accepted':
      return {
        label: 'You’re riding',
        badge: { bg: theme.accepted, fg: theme.acceptedText },
        card: {
          borderWidth: 1.5,
          borderColor: theme.accepted,
          backgroundColor: theme.acceptedSoft,
        },
        accent: theme.accepted,
      };
    case 'closed':
      return {
        label: 'No answer',
        badge: grey,
        card: { opacity: 0.75 },
        accent: theme.textSecondary,
      };
    case 'full':
      return { label: 'Full', badge: grey, card: { opacity: 0.75 }, accent: theme.textSecondary };
    case 'completed':
      return { label: 'Rode', badge: grey, card: {}, accent: theme.textSecondary };
    case 'cancelled':
      return {
        label: 'Cancelled by driver',
        badge: { bg: theme.danger, fg: '#ffffff' },
        card: { opacity: 0.8 },
        accent: theme.textSecondary,
      };
  }
}

export function RideCard({ ride }: { ride: Ride }) {
  const theme = useTheme();
  const { routes, now } = useRides();
  const suburb = useSuburbs([ride.spot]);
  const left = seatsLeft(ride);
  const mine = myRequest(ride);
  const pendingForMe = ride.requests.filter((r) => r.status === 'pending').length;

  // My own ride: brand blue, with requests / seats filled. Anyone else's: my rider status in blue / grey.
  const driving = isMyRide(ride);
  const status = driving ? null : riderStatus(routes, ride, now);
  const look = status ? riderLook(status, theme, { seatsLeft: left }) : null;
  const label = look
    ? status === 'closed' && !mine
      ? 'Requests closed'
      : look.label
    : pendingForMe > 0
      ? `${pendingForMe} request${pendingForMe === 1 ? '' : 's'}`
      : `${acceptedCount(ride)}/${ride.seatsTotal} seats filled`;
  const badge = look ? look.badge : { bg: theme.primary, fg: theme.primaryText };
  const accent = look ? look.accent : theme.primary;

  return (
    <Link href={{ pathname: '/ride/[id]', params: { id: ride.id } }} asChild>
      <Pressable style={({ pressed }) => pressed && { opacity: 0.8 }}>
        <Card
          style={[
            // White with a thin edge, like the rest of the redesign; status colours override it
            { backgroundColor: theme.background, borderWidth: 1, borderColor: theme.border },
            look?.card,
          ]}>
          <View style={styles.topRow}>
            <ThemedText type="bodyBold">
              {formatDay(ride.departAt)} · {formatTripTime(ride)}
            </ThemedText>
            <View style={[styles.badge, { backgroundColor: badge.bg }]}>
              <ThemedText type="small" style={{ color: badge.fg, fontWeight: 700 }}>
                {label}
              </ThemedText>
            </View>
          </View>

          <RouteLine {...routeOf(ride)} color={accent} />

          <View style={[styles.footer, { borderTopColor: theme.border }]}>
            <Avatar name={ride.driver.name} size={28} />
            {isMyRide(ride) ? (
              <ThemedText type="small" style={{ flex: 1 }}>
                You’re driving
              </ThemedText>
            ) : (
              // Say who this is: the person driving, not another rider
              <View style={{ flex: 1 }}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.role}>
                  Driver
                </ThemedText>
                <ThemedText type="smallBold" numberOfLines={1}>
                  {ride.driver.name}
                </ThemedText>
              </View>
            )}
            <ThemedText
              type="small"
              themeColor="textSecondary"
              numberOfLines={1}
              style={styles.place}>
              {suburb(ride.spot, ride.place)
                ? `${ride.direction === 'toCampus' ? 'from' : 'to'} ${suburb(ride.spot, ride.place)}`
                : ' '}
            </ThemedText>
            {ride.repeatWeekly ? (
              <ThemedText type="small" themeColor="textSecondary">
                · Weekly
              </ThemedText>
            ) : null}
          </View>
        </Card>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  place: {
    flexShrink: 1,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  route: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  rail: {
    alignItems: 'center',
    paddingVertical: 7,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  line: {
    width: 2,
    flex: 1,
    minHeight: 14,
  },
  stops: {
    flex: 1,
    gap: Spacing.one,
  },
  role: {
    fontSize: 12,
    lineHeight: 15,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
});
