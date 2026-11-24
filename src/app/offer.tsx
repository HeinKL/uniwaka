import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Screen } from '@/components/screen';
import { SpotPicker, spotCoord, type SpotValue } from '@/components/spot-picker';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, Field, Icon, SectionLabel } from '@/components/ui';
import { WhenPicker } from '@/components/when-picker';
import { Spacing } from '@/constants/theme';
import { CAMPUS, DIRECTION_LABEL, endpoints } from '@/data/campus';
import type { Direction } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { useMode } from '@/store/mode';
import { isMyRide, useRides } from '@/store/rides';
import { formatTime } from '@/utils/format';
import { driveMin } from '@/utils/timing';
import { notify } from '@/utils/notify';

// The time is always the time at Unitec: when you arrive (to campus) or leave (from campus).
// Suggestions are common class start / finish times; the picker covers anything else.
const SUGGESTED: Record<Direction, string[]> = {
  toCampus: ['08:00', '08:30', '09:00'],
  fromCampus: ['15:00', '16:30', '17:00'],
};
const DEFAULT_TIME: Record<Direction, string> = { toCampus: '08:30', fromCampus: '16:30' };
/** How far ahead a trip can be posted. */
const MAX_DAYS_AHEAD = 14;
/*
 * Driver safeguards are worked out for the driver, so posting a ride stays simple:
 * - requests close 30 min before they leave, or at 9 pm the night before for early starts;
 * - pickups may add up to 10 min in total, or 15 min when the drive itself is over 30 min.
 */
const NOTICE_MIN = 30;
const EARLY_START = { h: 7, m: 30 };
const NIGHT_BEFORE_HOUR = 21;

function autoNoticeMin(leaveAt: Date) {
  const early = leaveAt.getHours() * 60 + leaveAt.getMinutes() < EARLY_START.h * 60 + EARLY_START.m;
  if (!early) return NOTICE_MIN;
  const nightBefore = new Date(leaveAt);
  nightBefore.setDate(nightBefore.getDate() - 1);
  nightBefore.setHours(NIGHT_BEFORE_HOUR, 0, 0, 0);
  return Math.min(1440, Math.round((leaveAt.getTime() - nightBefore.getTime()) / 60_000));
}

const autoMaxExtraMin = (directMin: number) => (directMin > 30 ? 15 : 10);

const label12h = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

/** `minutes` before `date`. */
const otherEndTime = (date: Date, minutes: number) => new Date(date.getTime() - minutes * 60_000);

/** `hhmm` on `day` (local time). */
function at(day: Date, hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
}

/** Today at `hhmm`, or tomorrow if that's already passed (or it's late in the evening). */
function nextAt(now: number, hhmm: string) {
  const today = new Date(now);
  const d = at(today, hhmm);
  if (d.getTime() <= now || today.getHours() >= 18) d.setDate(d.getDate() + 1);
  return d;
}
const TIME_LABEL: Record<Direction, string> = {
  toCampus: `Arrive at ${CAMPUS.name}`,
  fromCampus: `Leave ${CAMPUS.name}`,
};

type OfferParams = {
  mode?: 'offer' | 'need';
  direction?: Direction;
  place?: string;
  /** Exact spot of the ride being posted again */
  lat?: string;
  lng?: string;
  time?: string;
  /** Exact date and time (ISO), e.g. from a rider's search on Home */
  at?: string;
  seats?: string;
  weekly?: string;
};

/**
 * Post a ride (driver) or ask for a lift (rider). The campus is always one end.
 * Drivers choose where they leave from (to campus) or head to (from campus); riders
 * choose their pickup / drop-off spot. Opens as a modal.
 * Accepts params so "Post again" can prefill a previous ride, and `mode=need` for rider mode.
 */
export default function OfferRideScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<OfferParams>();
  const { offerRide, postNeed, profile, location, rides, now, routes } = useRides();

  // Offer (driver) or ask for a lift (rider): from the link, else the app-wide mode
  const [appMode] = useMode();
  const mode: 'offer' | 'need' =
    params.mode === 'need' || params.mode === 'offer'
      ? params.mode
      : appMode === 'riding'
        ? 'need'
        : 'offer';
  const [direction, setDirectionState] = useState<Direction>(
    params.direction === 'fromCampus' ? 'fromCampus' : 'toCampus',
  );
  // The non-campus end: drivers' leaving point / destination, riders' pickup / drop-off spot.
  // `place` is the name others see; `pinned` is an exact spot from GPS, the map or "Post again".
  const usual = profile?.routeFrom ?? '';
  const [{ place, pinned }, setSpot] = useState<SpotValue>(() => {
    const lat = Number(params.lat);
    const lng = Number(params.lng);
    const exact = params.lat && params.lng && Number.isFinite(lat) && Number.isFinite(lng);
    return {
      place: params.place ?? usual,
      pinned: exact ? { latitude: lat, longitude: lng } : null,
    };
  });
  const [picking, setPicking] = useState(false);
  // Default time: "Post again" → your last ride this way → a common class time
  const usualTime = (d: Direction) => {
    const last = rides
      .filter((r) => isMyRide(r) && r.direction === d)
      .sort((a, b) => b.departAt.localeCompare(a.departAt))[0];
    return last ? new Date(last.departAt).toTimeString().slice(0, 5) : DEFAULT_TIME[d];
  };
  const [when, setWhen] = useState(() => {
    const exact = params.at ? new Date(params.at) : null;
    if (exact && !Number.isNaN(exact.getTime()) && exact.getTime() > now) return exact;
    return nextAt(
      now,
      params.time && /^\d\d:\d\d$/.test(params.time) ? params.time : usualTime(direction),
    );
  });
  const [seats, setSeats] = useState(Number(params.seats) || 3);
  const [weekly, setWeekly] = useState(params.weekly === '1');
  const [showNote, setShowNote] = useState(false);
  const [notes, setNotes] = useState('');

  const driving = mode === 'offer';
  const toCampus = direction === 'toCampus';
  const canSubmit = place.trim().length > 1;

  // Changing direction keeps the day but moves to that direction's usual time
  const setDirection = (d: Direction) => {
    setDirectionState(d);
    setWhen((w) => at(w, usualTime(d)));
  };

  const spot = spotCoord({ place, pinned }, location.center);
  const spotLabel = driving
    ? toCampus
      ? 'Leaving from'
      : 'Heading to'
    : toCampus
      ? 'Pickup spot'
      : 'Drop-off area';

  const [saving, setSaving] = useState(false);

  // Day range for the picker: today to MAX_DAYS_AHEAD days ahead
  const firstDay = new Date(now);
  firstDay.setHours(0, 0, 0, 0);
  const lastDay = new Date(firstDay);
  lastDay.setDate(lastDay.getDate() + MAX_DAYS_AHEAD);
  lastDay.setHours(23, 59, 0, 0);
  const passed = when.getTime() < now;
  const isToday = when.toDateString() === new Date(now).toDateString();
  const suggestions = SUGGESTED[direction].filter((t) => !isToday || at(when, t).getTime() > now);

  // The other end of the trip, from distance: when to leave your spot / when you'll get there
  const travelMin = Math.max(
    5,
    Math.round(driveMin(routes, ...endpoints({ direction, spot }), when) / 5) * 5,
  );
  // When the driver leaves without pickups, and when requests would close
  const leaveAt = toCampus ? otherEndTime(when, travelMin) : when;
  const noticeMin = autoNoticeMin(leaveAt);
  const maxExtraMin = autoMaxExtraMin(driveMin(routes, ...endpoints({ direction, spot }), when));
  // Shown to the driver (read-only): when requests close, and the most pickups can add
  const closesAt = new Date(leaveAt.getTime() - noticeMin * 60_000);
  const closesLabel =
    closesAt.toDateString() === leaveAt.toDateString()
      ? formatTime(closesAt.toISOString())
      : `${formatTime(closesAt.toISOString())} the night before`;
  const earliest = new Date(leaveAt.getTime() - (toCampus ? maxExtraMin : 0) * 60_000);
  const otherEnd = new Date(when.getTime() + (toCampus ? -1 : 1) * travelMin * 60_000);
  const placeName = place.trim() || 'your spot';

  const submit = async () => {
    const departAt = when;
    if (departAt.getTime() < Date.now()) {
      notify('That time has passed', 'Pick a later time or another day.');
      return;
    }

    const trip = { direction, place: place.trim(), spot, departAt };
    setSaving(true);
    if (!driving) {
      const needId = await postNeed(trip);
      setSaving(false);
      if (needId) router.back();
      return;
    }
    const rideId = await offerRide({
      ...trip,
      seatsTotal: seats,
      repeatWeekly: weekly,
      noticeMin,
      maxExtraMin,
      notes: notes.trim() || undefined,
    });
    setSaving(false);
    if (rideId) router.replace({ pathname: '/ride/[id]', params: { id: rideId } });
  };

  const step = (d: number) => setSeats((s) => Math.min(6, Math.max(1, s + d)));
  const stepButton = (d: number) => (
    <Pressable
      key={d}
      accessibilityLabel={d < 0 ? 'Fewer seats' : 'More seats'}
      onPress={() => step(d)}
      style={({ pressed }) => [
        styles.stepButton,
        { backgroundColor: theme.backgroundSelected, opacity: pressed ? 0.6 : 1 },
      ]}>
      <ThemedText style={styles.stepText}>{d < 0 ? '−' : '+'}</ThemedText>
    </Pressable>
  );

  return (
    <Screen withTabBar={false}>
      <Stack.Screen options={{ title: driving ? 'Offer a ride' : 'Need a ride' }} />

      <SectionLabel>Direction</SectionLabel>
      <View style={styles.row}>
        {(['toCampus', 'fromCampus'] as const).map((d) => (
          <Chip
            key={d}
            label={`🎓 ${DIRECTION_LABEL[d]}`}
            selected={direction === d}
            onPress={() => setDirection(d)}
          />
        ))}
      </View>

      <ThemedText type="smallBold">{spotLabel}</ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${spotLabel}: ${place || 'not chosen'}. Choose on map`}
        onPress={() => setPicking(true)}
        style={({ pressed }) => [
          styles.spotBox,
          {
            backgroundColor: theme.backgroundElement,
            borderColor: theme.border,
            opacity: pressed ? 0.7 : 1,
          },
        ]}>
        <ThemedText style={styles.spotIcon}>📍</ThemedText>
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold">{place || 'Choose a spot'}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {toCampus ? `→ ${CAMPUS.fullName}` : `${CAMPUS.fullName} →`}
          </ThemedText>
        </View>
        <ThemedText type="small" themeColor="primary">
          Map ›
        </ThemedText>
      </Pressable>

      {picking && (
        <SpotPicker
          value={{ place, pinned }}
          onDone={(v) => {
            setSpot(v);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
          label={spotLabel}
          direction={direction}
          showRoute={driving}
          usual={usual}
          fallback={location.center}
        />
      )}

      <SectionLabel>When</SectionLabel>
      <WhenPicker
        value={when}
        onChange={setWhen}
        minimumDate={firstDay}
        maximumDate={lastDay}
        timeLabel={TIME_LABEL[direction]}
      />
      {suggestions.length ? (
        <View style={styles.row}>
          {suggestions.map((t) => (
            <Chip
              key={t}
              label={label12h(t)}
              selected={when.toTimeString().slice(0, 5) === t}
              onPress={() => setWhen((w) => at(w, t))}
            />
          ))}
        </View>
      ) : null}
      {passed ? (
        <ThemedText type="small" themeColor="danger">
          That time has passed. Pick a later time or another day.
        </ThemedText>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          {toCampus
            ? `Leave ${placeName} about ${formatTime(otherEnd.toISOString())}`
            : `Get to ${placeName} about ${formatTime(otherEnd.toISOString())}`}{' '}
          (~{travelMin} min drive, estimate)
        </ThemedText>
      )}

      {driving && (
        <>
          <Card style={styles.settingRow}>
            <ThemedText>Free seats</ThemedText>
            <View style={styles.stepper}>
              {stepButton(-1)}
              <ThemedText style={styles.stepValue}>{seats}</ThemedText>
              {stepButton(1)}
            </View>
          </Card>

          <Card style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <ThemedText>Repeat weekly</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Same day and time every week
              </ThemedText>
            </View>
            <Switch
              value={weekly}
              onValueChange={setWeekly}
              trackColor={{ true: theme.primary }}
              accessibilityLabel="Repeat weekly"
            />
          </Card>

          <Card style={[styles.info, { backgroundColor: theme.primarySoft }]}>
            <View style={styles.infoRow}>
              <Icon
                name={{ ios: 'clock.fill', android: 'schedule', web: 'schedule' }}
                color="primary"
                size={16}
              />
              <ThemedText type="small" style={{ flex: 1 }}>
                <ThemedText type="smallBold">Requests close at {closesLabel}</ThemedText>
                {noticeMin === NOTICE_MIN
                  ? ', 30 min before you leave, so nobody asks while you’re getting ready.'
                  : ', because you leave early. No pings in the morning.'}
              </ThemedText>
            </View>
            <View style={styles.infoRow}>
              <Icon
                name={{ ios: 'car.fill', android: 'directions_car', web: 'directions_car' }}
                color="primary"
                size={16}
              />
              <ThemedText type="small" style={{ flex: 1 }}>
                <ThemedText type="smallBold">Pickups add {maxExtraMin} min at most</ThemedText>
                {toCampus
                  ? `, so you’d leave no earlier than ${formatTime(earliest.toISOString())} and still arrive at ${formatTime(when.toISOString())}.`
                  : `, so you’re home no later than about ${formatTime(new Date(otherEnd.getTime() + maxExtraMin * 60_000).toISOString())}.`}
              </ThemedText>
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              You still choose who joins. Requests that don’t fit never reach you.
            </ThemedText>
          </Card>

          {showNote ? (
            <Field
              label="Note for riders"
              value={notes}
              onChangeText={setNotes}
              placeholder="Exact meeting point, car park, luggage space…"
              multiline
            />
          ) : (
            <Pressable onPress={() => setShowNote(true)}>
              <ThemedText type="smallBold" themeColor="primary">
                + Add a note (optional)
              </ThemedText>
            </Pressable>
          )}
        </>
      )}

      <Button
        label={saving ? 'Posting…' : driving ? 'Post ride' : 'Ask for a lift'}
        onPress={submit}
        disabled={!canSubmit || saving || passed}
      />
      <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
        {driving
          ? 'Rides on Uniwaka are always free — it’s a non-profit community.'
          : 'Nearby drivers will see your request on the map. Rides are always free.'}
      </ThemedText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  info: {
    gap: Spacing.two,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  stepButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontSize: 20,
    fontWeight: 700,
  },
  stepValue: {
    fontSize: 20,
    fontWeight: 700,
    minWidth: 20,
    textAlign: 'center',
  },
  center: {
    textAlign: 'center',
  },
  spotBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  spotIcon: {
    fontSize: 22,
  },
});
