import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SpotPicker, spotCoord, type SpotValue } from '@/components/spot-picker';
import { ThemedText } from '@/components/themed-text';
import { Button, Chip, Ribbon } from '@/components/ui';
import { WhenPicker } from '@/components/when-picker';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { CAMPUS } from '@/data/campus';
import type { Coord, Direction, Ride } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import type { Mode } from '@/store/mode';
import { useRides } from '@/store/rides';
import { notify } from '@/utils/notify';

/** What Home's map is filtered to. Each view (rider / driver) keeps its own. */
export type Filter = {
  direction: Direction;
  /** Rider: pickup spot. Driver without a ride then: start / destination. null = automatic */
  spot: SpotValue | null;
  /** Rider: arrive by / leave after. Driver: which day and time to show. null = any time / today */
  at: Date | null;
};

/** How many days ahead can be searched */
const DAYS = 14;

/** 8:30 am (to Unitec) or 4:30 pm (from Unitec), today if still ahead, otherwise tomorrow. */
export function defaultSearchTime(direction: Direction, now: number) {
  const d = new Date(now);
  d.setHours(direction === 'toCampus' ? 8 : 16, 30, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d;
}

/** The same day as `d`, at the usual time for `direction` (8:30 am to Unitec, 4:30 pm home). */
export function sameDayAt(d: Date, direction: Direction) {
  const next = new Date(d);
  next.setHours(direction === 'toCampus' ? 8 : 16, 30, 0, 0);
  return next;
}

/** Changing direction keeps the chosen day but moves to that direction's usual time. */
export function withDirection(f: Filter, direction: Direction): Filter {
  return {
    ...f,
    direction,
    at: f.at && direction !== f.direction ? sameDayAt(f.at, direction) : f.at,
  };
}

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d;
};

function dayLabel(day: Date, today: Date) {
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return day.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric' });
}

type Props = {
  role: Mode;
  value: Filter;
  now: number;
  /** The place shown for a filter's spot (the automatic one when it has none) */
  placeOf: (f: Filter) => string;
  /** The Apply button's words for a filter, e.g. "Show 5 rides" */
  applyLabel: (f: Filter) => string;
  /** Driver: the ride of mine a filter picks; its start (or end) is the spot, moved in place */
  rideFor: (f: Filter) => Ride | undefined;
  /** For the spot picker: the usual spot and where to start without one */
  usual: SpotValue | null;
  fallback: Coord;
  onApply: (f: Filter) => void;
  onClose: () => void;
  /** Extra things under the filters (the dev-only test location) */
  footer?: ReactNode;
};

/**
 * Home's search as its own full-screen page (a Modal, so it doesn't add to the screen count):
 * direction, spot and day + time, each in its own section. Nothing changes on the map until
 * Apply, whose label shows what you'd get ("Show 5 rides"). Back forgets the changes.
 */
export function FilterPage({
  role,
  value,
  now,
  placeOf,
  applyLabel,
  rideFor,
  usual,
  fallback,
  onApply,
  onClose,
  footer,
}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(value);
  const [pickingSpot, setPickingSpot] = useState(false);
  const { direction, at } = draft;
  const riding = role === 'riding';
  const { moveRide } = useRides();
  // A driver's posted ride fixes their start: changing the spot moves the ride itself
  const myRide = riding ? undefined : rideFor(draft);
  const [moving, setMoving] = useState(false);
  const toCampus = direction === 'toCampus';

  const today = startOfDay(now);
  const days = Array.from({ length: DAYS }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    return d;
  });
  // Drivers always look at one day (today unless chosen); riders can search any time
  const shownDay = at ? startOfDay(at.getTime()) : riding ? null : today;
  const pickDay = (day: Date) => {
    const base = at ?? defaultSearchTime(direction, now);
    const next = new Date(day);
    next.setHours(base.getHours(), base.getMinutes(), 0, 0);
    // Today after that time has passed: the next quarter hour instead
    if (next.getTime() <= now) {
      next.setTime(Math.ceil((now + 60_000) / (15 * 60_000)) * 15 * 60_000);
    }
    setDraft({ ...draft, at: next });
  };

  const spotLabel = riding
    ? toCampus
      ? 'Pickup spot'
      : 'Drop-off spot'
    : toCampus
      ? 'Where you’re leaving from'
      : 'Where you’re heading';
  const timeLabel = riding
    ? toCampus
      ? `Arrive at ${CAMPUS.name} by`
      : `Leave ${CAMPUS.name} after`
    : toCampus
      ? `Arrive at ${CAMPUS.name}`
      : `Leave ${CAMPUS.name}`;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      {/* A Modal needs its own gesture root (Android), for the spot picker's map */}
      <GestureHandlerRootView style={[styles.fill, { backgroundColor: theme.background }]}>
        <View style={[styles.header, { paddingTop: insets.top + Spacing.two }]}>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={styles.side}>
            <ThemedText type="smallBold" themeColor="primary">
              ‹ Back
            </ThemedText>
          </Pressable>
          <ThemedText style={styles.title}>When are you going?</ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset spot and time"
            onPress={() => setDraft({ direction, spot: null, at: null })}
            hitSlop={8}
            style={[styles.side, styles.right]}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              Reset
            </ThemedText>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {/* The trip as a ribbon: Unitec is always one end, so only the spot and time are asked */}
          <View style={styles.section}>
            <Ribbon
              from={toCampus ? `📍 ${placeOf(draft)}` : `🎓 ${CAMPUS.name}`}
              fromNote={
                toCampus
                  ? myRide
                    ? 'your ride’s start · tap to move'
                    : 'tap to change'
                  : 'Mt Albert'
              }
              to={toCampus ? `🎓 ${CAMPUS.name}` : `📍 ${placeOf(draft)}`}
              toNote={
                toCampus ? 'Mt Albert' : myRide ? 'your ride’s end · tap to move' : 'tap to change'
              }
              onPress={moving ? undefined : () => setPickingSpot(true)}
            />
            <View style={styles.chipRow}>
              <Chip
                label={`To ${CAMPUS.name}`}
                selected={toCampus}
                onPress={() => setDraft(withDirection(draft, 'toCampus'))}
              />
              <Chip
                label={`Home from ${CAMPUS.name}`}
                selected={!toCampus}
                onPress={() => setDraft(withDirection(draft, 'fromCampus'))}
              />
            </View>
            {!myRide && !draft.spot ? (
              <ThemedText type="small" themeColor="textSecondary">
                {spotLabel}: your location, or your usual spot when it’s off.
              </ThemedText>
            ) : null}
          </View>

          <View style={styles.section}>
            <ThemedText type="smallBold">{timeLabel}</ThemedText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}>
              {riding ? (
                <Chip
                  label="Any time"
                  selected={!at}
                  onPress={() => setDraft({ ...draft, at: null })}
                />
              ) : null}
              {days.map((d) => (
                <Chip
                  key={d.getTime()}
                  label={dayLabel(d, today)}
                  selected={shownDay?.getTime() === d.getTime()}
                  onPress={() => pickDay(d)}
                />
              ))}
            </ScrollView>
            {at || !riding ? (
              <WhenPicker
                timeOnly
                value={at ?? defaultSearchTime(direction, now)}
                onChange={(d) => setDraft({ ...draft, at: d })}
                minimumDate={today}
                maximumDate={days[days.length - 1]}
                timeLabel="Time"
              />
            ) : null}
            <ThemedText type="small" themeColor="textSecondary">
              {riding
                ? at
                  ? toCampus
                    ? 'Drivers arriving at this time or up to 30 min earlier.'
                    : 'Drivers leaving at this time or up to 30 min later.'
                  : 'Every driver on your way, soonest first.'
                : 'Shows your ride closest to this time, and riders who fit it.'}
            </ThemedText>
          </View>

          {footer}
        </ScrollView>

        <View
          style={[
            styles.footer,
            { borderTopColor: theme.border, paddingBottom: insets.bottom + Spacing.three },
          ]}>
          <View style={styles.apply}>
            <Button label={applyLabel(draft)} onPress={() => onApply(draft)} />
          </View>
        </View>

        {pickingSpot && myRide ? (
          <SpotPicker
            value={{ place: myRide.place, pinned: myRide.spot }}
            onDone={async (v) => {
              setPickingSpot(false);
              if (myRide.requests.some((r) => r.status === 'accepted')) {
                notify(
                  'Riders are already with you',
                  'Someone has a seat on this ride, so its start can’t move. Message them, or cancel and post a new ride.',
                );
                return;
              }
              setMoving(true);
              await moveRide(myRide.id, v.place, spotCoord(v, myRide.spot));
              setMoving(false);
            }}
            onClose={() => setPickingSpot(false)}
            label={toCampus ? 'Move your ride’s start' : 'Move your ride’s end'}
            direction={direction}
            showRoute
            usual={usual}
            fallback={myRide.spot}
          />
        ) : pickingSpot ? (
          <SpotPicker
            value={draft.spot ?? { place: placeOf(draft), pinned: null }}
            onDone={(v) => {
              setDraft({ ...draft, spot: v });
              setPickingSpot(false);
            }}
            onClose={() => setPickingSpot(false)}
            label={spotLabel}
            direction={direction}
            showRoute={false}
            usual={usual}
            fallback={fallback}
          />
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  side: { width: 72 },
  right: { alignItems: 'flex-end' },
  title: { flex: 1, textAlign: 'center', fontSize: 18, lineHeight: 24, fontWeight: 700 },
  body: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.four,
  },
  section: { gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chips: { gap: Spacing.two, paddingRight: Spacing.three },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  apply: { width: '100%', maxWidth: MaxContentWidth },
});
