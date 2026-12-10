import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { RidesMap } from '@/components/rides-map';
import type { MapPin } from '@/components/rides-map.types';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, Field, IconCircle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { CAMPUS, endpoints } from '@/data/campus';
import { nearbyName, PLACES, POPULAR_PLACES } from '@/data/places';
import type { Coord, Direction, Profile } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { currentPosition, useRides } from '@/store/rides';
import { notify } from '@/utils/notify';
import {
  localSuggestions,
  searchPlaces,
  streetAddress,
  type PlaceSuggestion,
} from '@/utils/place-search';

/** The non-campus end of a trip: the name others see, plus an exact pin if one was chosen. */
export type SpotValue = { place: string; pinned: Coord | null };

/** Where a spot sits on the map: an exact pin, else a known spot, else `fallback`. */
export function spotCoord({ place, pinned }: SpotValue, fallback: Coord): Coord {
  return pinned ?? PLACES[place.trim() as keyof typeof PLACES] ?? fallback;
}

/** A member's usual spot from their profile, with its pin when they chose one. */
export function usualSpot(profile: Profile | null | undefined): SpotValue | null {
  return profile?.routeFrom ? { place: profile.routeFrom, pinned: profile.spot } : null;
}

/** "10 Francis Ryan Close, Mount Albert, Auckland 1025" → "10 Francis Ryan Close, Mount Albert" */
function shortAddress(address: string) {
  return address.split(', ').slice(0, 2).join(', ');
}

/**
 * The full street address of a point (Photon reverse lookup, cached per point), with whether it's
 * still being looked up. `null` coord: nothing to look up.
 */
export function useStreetAddress(coord: Coord | null) {
  const key = coord ? `${coord.latitude.toFixed(5)},${coord.longitude.toFixed(5)}` : '';
  const [found, setFound] = useState<{ key: string; address: string | null }>({
    key: '',
    address: null,
  });
  useEffect(() => {
    if (!coord) return;
    let active = true;
    streetAddress(coord).then((address) => active && setFound({ key, address }));
    return () => {
      active = false;
    };
    // Only when the point changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const fresh = found.key === key;
  return { address: fresh ? found.address : null, loading: Boolean(coord) && !fresh };
}

const LOCATION_ERRORS = {
  denied: ['Location is off', 'Allow location access for Uniwaka, or pick your spot on the map.'],
  'outside-nz': ['You seem to be outside New Zealand', 'Pick your spot on the map instead.'],
  unavailable: ['Couldn’t find your location', 'Try again, or pick your spot on the map.'],
} as const;

type Props = {
  value: SpotValue;
  onDone: (value: SpotValue) => void;
  onClose: () => void;
  /** Title, e.g. "Leaving from" or "Pickup spot" */
  label: string;
  direction: Direction;
  /** Draw the driver's route from / to the campus */
  showRoute: boolean;
  /** The member's usual spot from their profile, offered as a quick pick */
  usual: SpotValue | null;
  /** Used when the spot has no pin and isn't a known place */
  fallback: Coord;
};

/**
 * Full-screen map for choosing a spot three ways: your current location, typing an address,
 * or tapping the map / dragging the pin (plus your usual spot and popular spots). The chosen
 * spot's full street address shows as you go; changes apply on "Use this spot".
 * A modal over the screen rather than its own route, to keep the screen count down.
 */
export function SpotPicker(props: Props) {
  return (
    <Modal visible animationType="slide" onRequestClose={props.onClose}>
      <SafeAreaProvider>
        <PickerBody {...props} />
      </SafeAreaProvider>
    </Modal>
  );
}

type Way = 'gps' | 'type' | 'map';

function PickerBody({
  value,
  onDone,
  onClose,
  label,
  direction,
  showRoute,
  usual,
  fallback,
}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { routes } = useRides();
  // A named spot with no known position (e.g. "Near Pt Chevalier shops" from your location)
  // starts pinned at `fallback`, where that name came from
  const [draft, setDraft] = useState<SpotValue>(() =>
    value.pinned || value.place.trim() in PLACES || !value.place.trim()
      ? value
      : { place: value.place, pinned: fallback },
  );
  const [way, setWay] = useState<Way>('map');
  // Held still while the pin is dragged, so the map doesn't jump around
  const [frameAt, setFrameAt] = useState<Coord | null>(null);
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{
    query: string;
    items: PlaceSuggestion[];
    failed?: boolean;
  }>({ query: '', items: [] });

  const q = query.trim();
  const remote = way === 'type' && q.length >= 3;

  // Search as you type, debounced; stale requests are cancelled
  useEffect(() => {
    if (!remote) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(q, ctrl.signal)
        .then((items) => setResults({ query: q, items }))
        .catch(() => {
          if (!ctrl.signal.aborted) setResults({ query: q, items: [], failed: true });
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [remote, q]);

  const fresh = results.query === q;
  const local = way === 'type' ? localSuggestions(q) : [];
  const suggestions = [
    ...local,
    ...(remote && fresh ? results.items.filter((r) => !local.some((l) => l.name === r.name)) : []),
  ].slice(0, 5);
  const searchStatus = !remote
    ? null
    : !fresh
      ? 'searching'
      : results.failed
        ? 'Search isn’t available right now. Pick your spot on the map instead.'
        : suggestions.length === 0
          ? 'No matches. Try a street name, or pick your spot on the map.'
          : null;

  const spot = spotCoord(draft, fallback);
  const known = Boolean(draft.pinned) || draft.place.trim() in PLACES;
  const { address, loading } = useStreetAddress(known ? spot : null);

  /** A new pin: named after the nearest spot at first, then after its street once that's known. */
  const pinAt = (coord: Coord) => {
    const guess = nearbyName(coord);
    setDraft({ place: guess, pinned: coord });
    streetAddress(coord).then((a) => {
      if (!a) return;
      setDraft((d) =>
        d.pinned === coord && d.place === guess ? { ...d, place: shortAddress(a) } : d,
      );
    });
  };

  const pickSuggestion = (sug: PlaceSuggestion) => {
    Keyboard.dismiss();
    setDraft({ place: sug.name, pinned: sug.coord });
    setFrameAt(sug.coord);
    setQuery('');
    setWay('map');
  };

  const chooseSpot = (v: SpotValue) => {
    setDraft(v);
    setFrameAt(null);
    setWay('map');
  };

  const movePin = (coord: Coord) => {
    Keyboard.dismiss();
    setWay('map');
    setFrameAt((f) => f ?? spot);
    pinAt(coord);
  };

  const locateMe = async () => {
    Keyboard.dismiss();
    setWay('gps');
    setLocating(true);
    const fix = await currentPosition();
    setLocating(false);
    if (!fix.coord) {
      const [title, body] = LOCATION_ERRORS[fix.reason];
      notify(title, body);
      setWay('map');
      return;
    }
    pinAt(fix.coord);
    setFrameAt(fix.coord);
  };

  const startTyping = () => setWay('type');

  const pins: MapPin[] = [
    { id: 'campus', kind: 'campus', coordinate: CAMPUS.coord, mine: false, title: CAMPUS.name },
    ...(known
      ? [
          {
            id: 'spot',
            kind: 'me' as const,
            coordinate: spot,
            mine: true,
            title: draft.place,
            draggable: true,
          },
        ]
      : []),
  ];
  const topBar = insets.top + 64;
  const ways: { id: Way; icon: string; label: string; onPress: () => void }[] = [
    {
      id: 'gps',
      icon: '📍',
      label: locating ? 'Locating…' : 'Current location',
      onPress: locateMe,
    },
    { id: 'type', icon: '⌨️', label: 'Type address', onPress: startTyping },
    {
      id: 'map',
      icon: '🗺️',
      label: 'Pick on map',
      onPress: () => {
        Keyboard.dismiss();
        setWay('map');
      },
    },
  ];

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <RidesMap
        pins={pins}
        selectedId={null}
        onSelect={() => {}}
        route={showRoute && known ? routes.line(endpoints({ direction, spot })) : undefined}
        fitTo={known ? [frameAt ?? spot, CAMPUS.coord] : [fallback, CAMPUS.coord]}
        onPinDrag={(_, c) => movePin(c)}
        onMapPress={movePin}
        padding={{ top: topBar + 40, bottom: 420, left: 48, right: 48 }}
        // The bottom sheet covers the bottom of the map, so the credit goes under the top bar
        attribution={{ top: topBar + 8 }}
      />

      <View
        style={[styles.topBar, { paddingTop: insets.top + Spacing.two }]}
        pointerEvents="box-none">
        <Card style={[styles.topCard, styles.shadow]}>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8}>
            <ThemedText themeColor="primary">Cancel</ThemedText>
          </Pressable>
          <ThemedText type="smallBold">{label}</ThemedText>
          <View style={styles.topSpacer} />
        </Card>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.bottom}
        pointerEvents="box-none">
        <Card
          style={[styles.sheet, styles.shadow, { paddingBottom: insets.bottom + Spacing.three }]}>
          <View style={styles.ways}>
            {ways.map((w) => {
              const on = way === w.id;
              return (
                <Pressable
                  key={w.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={w.onPress}
                  style={({ pressed }) => [
                    styles.way,
                    {
                      backgroundColor: on ? theme.primary : theme.primarySoft,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}>
                  <ThemedText style={styles.wayIcon}>{w.icon}</ThemedText>
                  <ThemedText
                    type="small"
                    numberOfLines={2}
                    style={[styles.wayLabel, { color: on ? theme.primaryText : theme.primary }]}>
                    {w.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          {way === 'type' ? (
            <>
              <Field
                autoFocus
                label="Address or place"
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
                autoCorrect={false}
                placeholder="e.g. 12 New North Road, Kingsland"
              />
              {q.length >= 2 ? (
                <View style={[styles.results, { borderColor: theme.border }]}>
                  {suggestions.map((sug, i) => (
                    <Pressable
                      key={sug.id}
                      accessibilityRole="button"
                      onPress={() => pickSuggestion(sug)}
                      style={({ pressed }) => [
                        styles.result,
                        i > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderColor: theme.border,
                        },
                        pressed && { backgroundColor: theme.backgroundSelected },
                      ]}>
                      <ThemedText type="smallBold" numberOfLines={1}>
                        📍 {sug.name}
                      </ThemedText>
                      {sug.detail ? (
                        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                          {sug.detail}
                        </ThemedText>
                      ) : null}
                    </Pressable>
                  ))}
                  {searchStatus === 'searching' ? (
                    <ActivityIndicator style={styles.result} color={theme.primary} />
                  ) : searchStatus ? (
                    <ThemedText type="small" themeColor="textSecondary" style={styles.result}>
                      {searchStatus}
                    </ThemedText>
                  ) : null}
                </View>
              ) : null}
            </>
          ) : (
            <>
              <View style={styles.chosen}>
                <IconCircle icon="📍" size={40} />
                <View style={styles.flex}>
                  <ThemedText type="smallBold" numberOfLines={2}>
                    {known ? draft.place : 'No spot yet'}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
                    {!known
                      ? 'Use your current location, type an address, or tap the map.'
                      : loading
                        ? 'Finding the street address…'
                        : (address ?? 'No street address here. The pin shows the spot.')}
                  </ThemedText>
                </View>
              </View>
              {way === 'map' && known ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Tap the map or drag 📍 to move your spot.
                </ThemedText>
              ) : null}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.scrollRow}
                keyboardShouldPersistTaps="handled">
                {usual ? (
                  <Chip
                    label={`🏠 ${usual.place}`}
                    selected={draft.place === usual.place && draft.pinned === usual.pinned}
                    onPress={() => chooseSpot(usual)}
                  />
                ) : null}
                {POPULAR_PLACES.map((p) => (
                  <Chip
                    key={p}
                    label={p}
                    selected={!draft.pinned && draft.place === p}
                    onPress={() => chooseSpot({ place: p, pinned: null })}
                  />
                ))}
              </ScrollView>
            </>
          )}
          <Button
            label="Use this spot"
            onPress={() => onDone({ place: draft.place.trim(), pinned: draft.pinned })}
            disabled={!known || draft.place.trim().length < 2}
          />
        </Card>
      </KeyboardAvoidingView>
    </View>
  );
}

/**
 * A chosen spot on a form: a small map with its pin, the spot's name and full street address.
 * Tap it to change the spot in the picker.
 */
export function SpotPreview({
  value,
  fallback,
  onPress,
  hint,
}: {
  value: SpotValue | null;
  fallback: Coord;
  onPress: () => void;
  /** Line under the address, e.g. "→ Unitec, Mt Albert" */
  hint?: string;
}) {
  const theme = useTheme();
  const known = Boolean(value && (value.pinned || value.place.trim() in PLACES));
  const spot = value ? spotCoord(value, fallback) : fallback;
  const { address, loading } = useStreetAddress(known ? spot : null);
  // About 1 km across, with the pin in the middle
  const box = [
    { latitude: spot.latitude - 0.004, longitude: spot.longitude - 0.005 },
    { latitude: spot.latitude + 0.004, longitude: spot.longitude + 0.005 },
  ];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${value?.place || 'No spot chosen'}. Change spot`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.preview,
        {
          borderColor: theme.border,
          backgroundColor: theme.background,
          opacity: pressed ? 0.8 : 1,
        },
      ]}>
      {known ? (
        <View style={styles.previewMap} pointerEvents="none">
          <RidesMap
            pins={[{ id: 'spot', kind: 'me', coordinate: spot, mine: true, title: value!.place }]}
            selectedId={null}
            onSelect={() => {}}
            fitTo={box}
            padding={{ top: 16, bottom: 16, left: 16, right: 16 }}
          />
        </View>
      ) : null}
      <View style={styles.previewText}>
        <IconCircle icon="📍" />
        <View style={styles.flex}>
          <ThemedText type="smallBold" numberOfLines={2}>
            {known ? value!.place : 'Choose your spot'}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
            {!known
              ? 'Current location, an address, or a pin on the map'
              : loading
                ? 'Finding the street address…'
                : (address ?? 'Pinned on the map')}
          </ThemedText>
          {hint ? (
            <ThemedText type="small" themeColor="textSecondary">
              {hint}
            </ThemedText>
          ) : null}
        </View>
        <ThemedText type="smallBold" themeColor="primary">
          {known ? 'Change' : 'Choose'}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  flex: {
    flex: 1,
    gap: 2,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: Spacing.three,
    right: Spacing.three,
  },
  topCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  topSpacer: {
    width: 48,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    gap: Spacing.three,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  ways: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  way: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.one,
    borderRadius: 14,
  },
  wayIcon: {
    fontSize: 20,
    lineHeight: 26,
  },
  wayLabel: {
    fontWeight: 700,
    textAlign: 'center',
  },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  results: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    overflow: 'hidden',
  },
  result: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    gap: 2,
  },
  scrollRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  preview: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    overflow: 'hidden',
  },
  previewMap: {
    height: 150,
  },
  previewText: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
  },
  shadow: {
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
