import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon, IconText, type AppIconName } from '@/components/app-icon';
import { RidesMap } from '@/components/rides-map';
import type { MapPin } from '@/components/rides-map.types';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, IconCircle } from '@/components/ui';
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
  // Held here so the Android back button steps from the map back to the search list first
  const [stage, setStage] = useState<Stage>('search');
  return (
    <Modal
      visible
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => (stage === 'map' ? setStage('search') : props.onClose())}>
      <SafeAreaProvider>
        <PickerBody {...props} stage={stage} setStage={setStage} />
      </SafeAreaProvider>
    </Modal>
  );
}

type Stage = 'search' | 'map';

/** One tappable place in the search list: icon, name, a line under it. */
function PlaceRow({
  icon,
  title,
  detail,
  onPress,
  first,
}: {
  icon: AppIconName;
  title: string;
  detail?: string | null;
  onPress: () => void;
  first?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border },
        pressed && { backgroundColor: theme.backgroundSelected },
      ]}>
      <IconCircle icon={icon} size={40} />
      <View style={styles.flex}>
        <ThemedText type="bodyBold" numberOfLines={1}>
          {title}
        </ThemedText>
        {detail ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {detail}
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

function PickerBody({
  stage,
  setStage,
  value,
  onDone,
  onClose,
  label,
  direction,
  showRoute,
  usual,
  fallback,
}: Props & { stage: Stage; setStage: (s: Stage) => void }) {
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
  // Like Uber: first a search list (current location, set on map, saved and popular places),
  // then the map to fine-tune the pin and confirm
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
  const remote = stage === 'search' && q.length >= 3;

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
  const local = localSuggestions(q);
  const suggestions = [
    ...local,
    ...(remote && fresh ? results.items.filter((r) => !local.some((l) => l.name === r.name)) : []),
  ].slice(0, 6);
  const searchStatus = !remote
    ? null
    : !fresh
      ? 'searching'
      : results.failed
        ? 'Search isn’t available right now. Set your spot on the map instead.'
        : suggestions.length === 0
          ? 'No matches. Try a street name, or set your spot on the map.'
          : null;

  const spot = spotCoord(draft, fallback);
  const known = Boolean(draft.pinned) || draft.place.trim() in PLACES;
  const { address, loading } = useStreetAddress(known ? spot : null);

  /** A new pin: named after its street once that's known (the nearest spot's name if it isn't). */
  const pinAt = (coord: Coord) => {
    const guess = nearbyName(coord);
    // Keep the old name until the street is known, so the name changes once, not twice
    setDraft((d) => ({ place: d.pinned ? d.place : guess, pinned: coord }));
    streetAddress(coord).then((a) => {
      setDraft((d) => (d.pinned === coord ? { ...d, place: a ? shortAddress(a) : guess } : d));
    });
  };

  const showMap = () => {
    Keyboard.dismiss();
    setStage('map');
  };

  const pickSuggestion = (sug: PlaceSuggestion) => {
    setDraft({ place: sug.name, pinned: sug.coord });
    setFrameAt(sug.coord);
    setQuery('');
    showMap();
  };

  const chooseSpot = (v: SpotValue) => {
    setDraft(v);
    setFrameAt(null);
    showMap();
  };

  /** "Set location on map": start from the current pin, or drop one where the map is framed. */
  const setOnMap = () => {
    if (!known) pinAt(fallback);
    showMap();
  };

  const movePin = (coord: Coord) => {
    Keyboard.dismiss();
    setFrameAt((f) => f ?? spot);
    pinAt(coord);
  };

  const locateMe = async () => {
    Keyboard.dismiss();
    setLocating(true);
    const fix = await currentPosition();
    setLocating(false);
    if (!fix.coord) {
      const [title, body] = LOCATION_ERRORS[fix.reason];
      notify(title, body);
      return;
    }
    pinAt(fix.coord);
    setFrameAt(fix.coord);
    setQuery('');
    showMap();
  };

  const confirm = () => onDone({ place: draft.place.trim(), pinned: draft.pinned });

  if (stage === 'search') {
    return (
      <View
        style={[
          styles.fill,
          { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two },
        ]}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            hitSlop={8}
            style={[styles.round, { backgroundColor: theme.primarySoft }]}>
            <AppIcon name="close" size={20} themeColor="primary" />
          </Pressable>
          <ThemedText type="title" style={styles.headerTitle}>
            {label}
          </ThemedText>
        </View>
        <View style={[styles.search, { backgroundColor: theme.primarySoft }]}>
          <View style={[styles.dot, { backgroundColor: theme.primary }]} />
          <TextInput
            autoFocus
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
            placeholder="Search address or place"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text }]}
          />
          {query ? (
            <Pressable accessibilityLabel="Clear" onPress={() => setQuery('')} hitSlop={8}>
              <AppIcon name="close" size={18} themeColor="textSecondary" />
            </Pressable>
          ) : null}
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Spacing.four }]}>
          {q.length >= 2 ? (
            <>
              {suggestions.map((sug, i) => (
                <PlaceRow
                  key={sug.id}
                  first={i === 0}
                  icon="pin"
                  title={sug.name}
                  detail={sug.detail}
                  onPress={() => pickSuggestion(sug)}
                />
              ))}
              {searchStatus === 'searching' ? (
                <ActivityIndicator style={styles.status} color={theme.primary} />
              ) : searchStatus ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.status}>
                  {searchStatus}
                </ThemedText>
              ) : null}
            </>
          ) : (
            <>
              <PlaceRow
                first
                icon="locate"
                title="Current location"
                detail={locating ? 'Locating…' : 'Use where you are now'}
                onPress={locateMe}
              />
              <PlaceRow
                icon="map"
                title="Set location on map"
                detail="Drop a pin exactly where you want"
                onPress={setOnMap}
              />
              {usual ? (
                <PlaceRow
                  icon="home"
                  title={usual.place}
                  detail="Your usual spot"
                  onPress={() => chooseSpot(usual)}
                />
              ) : null}
              <ThemedText type="heading" style={styles.section}>
                Popular spots
              </ThemedText>
              {POPULAR_PLACES.map((p, i) => (
                <PlaceRow
                  key={p}
                  first={i === 0}
                  icon="pin"
                  title={p}
                  onPress={() => chooseSpot({ place: p, pinned: null })}
                />
              ))}
            </>
          )}
        </ScrollView>
      </View>
    );
  }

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
        padding={{ top: topBar + 40, bottom: 300, left: 48, right: 48 }}
        // The bottom sheet covers the bottom of the map, so the credit goes under the top bar
        attribution={{ top: topBar + 8 }}
      />

      <View
        style={[styles.topBar, { paddingTop: insets.top + Spacing.two }]}
        pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to search"
          onPress={() => setStage('search')}
          style={[styles.round, styles.shadow, { backgroundColor: theme.background }]}>
          <AppIcon name="back" size={24} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search again"
          onPress={() => setStage('search')}
          style={[styles.pill, styles.shadow, { backgroundColor: theme.background }]}>
          <View style={[styles.dot, { backgroundColor: theme.primary }]} />
          <ThemedText type="bodyBold" numberOfLines={1} style={styles.flex}>
            {known ? draft.place : label}
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.bottom} pointerEvents="box-none">
        <Card
          style={[styles.sheet, styles.shadow, { paddingBottom: insets.bottom + Spacing.three }]}>
          <View style={styles.chosen}>
            <IconCircle icon="pin" size={40} />
            <View style={styles.flex}>
              <ThemedText type="bodyBold" numberOfLines={2}>
                {known ? draft.place : 'Tap the map to drop a pin'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
                {!known
                  ? 'Or go back and search for an address.'
                  : loading
                    ? 'Finding the street address…'
                    : (address ?? 'No street address here. The pin shows the spot.')}
              </ThemedText>
            </View>
          </View>
          {known ? (
            <IconText icon="pin" themeColor="textSecondary">
              Tap the map or drag the pin to fine-tune the spot.
            </IconText>
          ) : null}
          <Button
            label="Confirm spot"
            onPress={confirm}
            disabled={!known || draft.place.trim().length < 2}
          />
        </Card>
      </View>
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
        <IconCircle icon="pin" />
        <View style={styles.flex}>
          <ThemedText type="bodyBold" numberOfLines={2}>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
  },
  headerTitle: {
    flex: 1,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    paddingHorizontal: Spacing.three,
    height: 52,
    borderRadius: 14,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 0,
  },
  list: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  section: {
    marginTop: Spacing.four,
    marginBottom: Spacing.one,
  },
  status: {
    paddingVertical: Spacing.three,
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
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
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
