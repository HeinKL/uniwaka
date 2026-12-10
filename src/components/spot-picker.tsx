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
import { Button, Card, Chip, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { CAMPUS, endpoints } from '@/data/campus';
import { nearbyName, PLACES, POPULAR_PLACES } from '@/data/places';
import type { Coord, Direction } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { currentPosition, useRides } from '@/store/rides';
import { notify } from '@/utils/notify';
import { localSuggestions, searchPlaces, type PlaceSuggestion } from '@/utils/place-search';

/** The non-campus end of a trip: the name others see, plus an exact pin if one was chosen. */
export type SpotValue = { place: string; pinned: Coord | null };

/** Where a spot sits on the map: an exact pin, else a known spot, else `fallback`. */
export function spotCoord({ place, pinned }: SpotValue, fallback: Coord): Coord {
  return pinned ?? PLACES[place.trim() as keyof typeof PLACES] ?? fallback;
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
  /** Field label, e.g. "Leaving from" or "Pickup spot" */
  label: string;
  direction: Direction;
  /** Draw the driver's route from / to the campus */
  showRoute: boolean;
  /** The member's usual spot from their profile */
  usual: string;
  /** Used when the spot has no pin and isn't a known place */
  fallback: Coord;
};

/**
 * Full-screen map for choosing a spot: the usual spot, the current location, a popular
 * spot, or anywhere on the map (tap it or drag the pin). Changes apply on "Done".
 * A modal over the offer screen rather than its own route, to keep the screen count down.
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
  const [draft, setDraft] = useState(value);
  // Once the user types a name, moving the pin keeps it instead of renaming the spot
  const [typedName, setTypedName] = useState(false);
  // Held still while the pin is dragged, so the map doesn't jump around
  const [frameAt, setFrameAt] = useState<Coord | null>(null);
  const [locating, setLocating] = useState(false);
  // While the user types, suggestions replace the chips
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<{
    query: string;
    items: PlaceSuggestion[];
    failed?: boolean;
  }>({ query: '', items: [] });

  const query = draft.place.trim();
  const remote = searching && query.length >= 3;

  // Search as you type, debounced; stale requests are cancelled
  useEffect(() => {
    if (!remote) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(query, ctrl.signal)
        .then((items) => setResults({ query, items }))
        .catch(() => {
          if (!ctrl.signal.aborted) setResults({ query, items: [], failed: true });
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [remote, query]);

  const fresh = results.query === query;
  const local = searching ? localSuggestions(query) : [];
  const suggestions = [
    ...local,
    ...(remote && fresh ? results.items.filter((r) => !local.some((l) => l.name === r.name)) : []),
  ].slice(0, 6);
  const searchStatus = !remote
    ? null
    : !fresh
      ? 'searching'
      : results.failed
        ? 'Search isn’t available right now. Keep your name and place the pin on the map.'
        : suggestions.length === 0
          ? 'No matches. Keep your name and place the pin on the map.'
          : null;

  const pickSuggestion = (sug: PlaceSuggestion) => {
    Keyboard.dismiss();
    setDraft({ place: sug.name, pinned: sug.coord });
    // Keep the chosen name if the pin is nudged afterwards
    setTypedName(true);
    setSearching(false);
    setFrameAt(sug.coord);
  };

  const spot = spotCoord(draft, fallback);
  const guessed = !draft.pinned && !(draft.place.trim() in PLACES);

  const chooseNamed = (place: string) => {
    setDraft({ place, pinned: null });
    setSearching(false);
    setTypedName(false);
    setFrameAt(null);
  };

  const movePin = (coord: Coord) => {
    setFrameAt((f) => f ?? spot);
    setDraft((d) => ({ place: typedName ? d.place : nearbyName(coord), pinned: coord }));
  };

  const locateMe = async () => {
    setLocating(true);
    const fix = await currentPosition();
    setLocating(false);
    if (!fix.coord) {
      const [title, body] = LOCATION_ERRORS[fix.reason];
      notify(title, body);
      return;
    }
    setDraft({ place: nearbyName(fix.coord), pinned: fix.coord });
    setTypedName(false);
    setSearching(false);
    setFrameAt(fix.coord);
  };

  const pins: MapPin[] = [
    { id: 'campus', kind: 'campus', coordinate: CAMPUS.coord, mine: false, title: CAMPUS.name },
    { id: 'spot', kind: 'me', coordinate: spot, mine: true, title: draft.place, draggable: true },
  ];
  const topBar = insets.top + 64;

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      <RidesMap
        pins={pins}
        selectedId={null}
        onSelect={() => {}}
        route={showRoute ? routes.line(endpoints({ direction, spot })) : undefined}
        fitTo={[frameAt ?? spot, CAMPUS.coord]}
        onPinDrag={(_, c) => movePin(c)}
        onMapPress={movePin}
        padding={{ top: topBar + 40, bottom: 380, left: 48, right: 48 }}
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
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            Tap or drag 📍
          </ThemedText>
        </Card>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.bottom}
        pointerEvents="box-none">
        <Card
          style={[styles.sheet, styles.shadow, { paddingBottom: insets.bottom + Spacing.three }]}>
          <Field
            label="Search or name your spot"
            value={draft.place}
            onChangeText={(place) => {
              setDraft((d) => ({ ...d, place }));
              setTypedName(true);
              setSearching(true);
            }}
            onSubmitEditing={() => setSearching(false)}
            returnKeyType="done"
            autoCorrect={false}
            placeholder="Street, place or suburb"
          />
          {searching && query.length >= 2 ? (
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
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  Keyboard.dismiss();
                  setSearching(false);
                }}
                style={[styles.result, styles.closeResults, { borderColor: theme.border }]}>
                <ThemedText type="small" themeColor="primary">
                  Use “{query}” as the name
                </ThemedText>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.row}>
                {usual ? (
                  <Chip
                    label={`🏠 ${usual}`}
                    selected={!draft.pinned && draft.place === usual}
                    onPress={() => chooseNamed(usual)}
                  />
                ) : null}
                <Chip
                  label={locating ? 'Locating…' : '📍 Current location'}
                  onPress={locating ? undefined : locateMe}
                />
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.scrollRow}
                keyboardShouldPersistTaps="handled">
                {POPULAR_PLACES.map((p) => (
                  <Chip
                    key={p}
                    label={p}
                    selected={!draft.pinned && draft.place === p}
                    onPress={() => chooseNamed(p)}
                  />
                ))}
              </ScrollView>
              <ThemedText type="small" themeColor="textSecondary">
                {guessed ? '📍 Pinned at your current location. ' : ''}Other members see this spot
                on the map. Your driver also gets its full street address once they accept you.
              </ThemedText>
            </>
          )}
          <Button
            label="Done"
            onPress={() => onDone({ place: draft.place.trim(), pinned: draft.pinned })}
            disabled={draft.place.trim().length < 2}
          />
        </Card>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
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
  hint: {
    textAlign: 'right',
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
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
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
  closeResults: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  scrollRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  shadow: {
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
