import { router } from 'expo-router';
import { useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Reanimated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatButton } from '@/components/chat';
import { RequestCard } from '@/components/request-card';
import { RideCard, riderLook } from '@/components/ride-card';
import { ModeSwitch } from '@/components/mode-switch';
import { BELL_SIZE, NotificationsBell, useHideBell } from '@/components/notifications';
import { RidesMap } from '@/components/rides-map';
import { useTopInset } from '@/components/screen';
import type { MapPin } from '@/components/rides-map.types';
import { SpotPicker, spotCoord, type SpotValue } from '@/components/spot-picker';
import { useSwipeDown } from '@/components/swipe-down';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, Segmented } from '@/components/ui';
import { WhenPicker } from '@/components/when-picker';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { CAMPUS, DIRECTION_LABEL, endpoints, meetingPoint, routeOf } from '@/data/campus';
import { nearbyName, PLACES } from '@/data/places';
import type { Coord, Direction, Ride, RideNeed } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import {
  isMyNeed,
  isMyRide,
  isPast,
  ME,
  myRequest,
  onDriversWay,
  riderStatus,
  seatsLeft,
  useRides,
} from '@/store/rides';
import { useMode, type Mode } from '@/store/mode';
import { formatDay, formatTime, formatTripTime } from '@/utils/format';
import {
  acceptedStops,
  canJoin,
  freshPending,
  planRide,
  rideLine,
  timeFits,
  type Stop,
} from '@/utils/timing';

type Role = Mode;
type Filter = {
  direction: Direction;
  /** Rider: pickup spot. Driver without a ride then: start / destination. null = automatic */
  spot: SpotValue | null;
  /** Rider: arrive by / leave after. Driver: which day and time to show. null = any time / today */
  at: Date | null;
};

const CAMPUS_PIN_ID = 'campus';
const ME_PIN_ID = 'me';
/** Width of map shown (degrees of longitude, about 3 km) when zooming in on a tapped pin */
const FOCUS_WIDTH = 0.035;

const byDate = (a: { departAt: string }, b: { departAt: string }) =>
  a.departAt.localeCompare(b.departAt);

/**
 * Home map. Everything shown is matched to a driver's route, not just "nearby":
 * - Riding: drivers going the same direction whose route passes your spot.
 * - Driving: riders going the same direction who are on your way.
 */
export default function HomeScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // Same top position as the other pages, so the mode switch never moves
  const topInset = useTopInset();
  const { height: screenH } = useWindowDimensions();
  const {
    rides,
    needs,
    profile,
    now,
    location,
    testLocation,
    setTestLocation,
    routes,
    memberName,
  } = useRides();
  const [pickingTest, setPickingTest] = useState(false);
  // Measured overlay card heights, so the map frames pins in the visible gap between them
  const [overlayH, setOverlayH] = useState({ top: 230, bottom: 260 });
  // The map's own size (it ends at the tab bar on Android), for zooming in on a tapped pin
  const [mapSize, setMapSize] = useState<{ w: number; h: number } | null>(null);
  // The app-wide mode (remembered on the device); Trips and the offer form follow it too
  const [role] = useMode();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Each view (rider / driver) keeps its own filters: direction, spot and day + time.
  // Mornings default to "to campus", afternoons to "from campus".
  const [filters, setFilters] = useState<Record<Role, Filter>>(() => {
    const d: Direction = new Date(now).getHours() < 12 ? 'toCampus' : 'fromCampus';
    return {
      riding: { direction: d, spot: null, at: null },
      driving: { direction: d, spot: null, at: null },
    };
  });
  const [pickingSpot, setPickingSpot] = useState(false);
  const [editingTime, setEditingTime] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sheet, setSheet] = useState<'rides' | null>(null);

  // Home places its own 🔔 in the bottom row (lined up with the main button), so the floating one
  // used on other tabs is hidden here
  useHideBell(true);

  if (!profile) return null;

  const { direction, spot: searchSpot, at: searchAt } = filters[role];
  const setFilter = (patch: Partial<Filter>, forRole: Role = role) => {
    setFilters((fs) => {
      const cur = fs[forRole];
      const next = { ...cur, ...patch };
      // Changing direction alone: keep the chosen day, but move to that direction's usual time
      // (a morning "arrive by" makes no sense as a "leave after" for going home)
      if (patch.direction && patch.direction !== cur.direction && cur.at && !('at' in patch)) {
        next.at = sameDayAt(cur.at, patch.direction);
      }
      return { ...fs, [forRole]: next };
    });
    setSelectedId(null);
  };

  // The viewer's own spot: real location, else their usual spot, else the campus
  const usualSpot = PLACES[profile.routeFrom as keyof typeof PLACES];
  const hereSpot: Coord = location.fallback ? (usualSpot ?? CAMPUS.coord) : location.center;

  const upcoming = <T extends { departAt: string; direction: Direction }>(xs: T[]) =>
    xs.filter((x) => !isPast(x, now) && x.direction === direction).sort(byDate);

  // My reference trip in this direction: what I've posted (the one closest to the searched
  // day and time, if any), or a "what if" from my spot
  const myRides = upcoming(rides.filter(isMyRide));
  const searchMs = searchAt?.getTime();
  const myRide =
    searchAt && searchMs !== undefined
      ? myRides
          .filter((r) => new Date(r.departAt).toDateString() === searchAt.toDateString())
          .sort(
            (a, b) =>
              Math.abs(new Date(a.departAt).getTime() - searchMs) -
              Math.abs(new Date(b.departAt).getTime() - searchMs),
          )[0]
      : // Drivers who haven't picked a time see today
        myRides.find((r) => new Date(r.departAt).toDateString() === new Date(now).toDateString());
  const myNeed = upcoming(needs.filter(isMyNeed))[0];
  // A searched spot: the rider's pickup, or the driver's start when they have no ride then
  const searched =
    searchSpot && (role === 'riding' || !myRide) ? spotCoord(searchSpot, hereSpot) : null;
  // Search spot: what was chosen in the filter, else where I am (or my usual spot). My own lift
  // request is shown as a pin but never silently changes the search.
  const mySpot =
    role === 'driving' ? (myRide?.spot ?? searched ?? hereSpot) : (searched ?? hereSpot);
  const myTrip = { direction, spot: mySpot };

  // Where I'd be picked up, and the name others see for it
  const myStop: Stop = {
    memberId: ME,
    place:
      (searched && searchSpot?.place) ||
      // 2. Driver view: my ride's spot, never my rider request's
      (role === 'driving' && myRide ? myRide.place : '') ||
      (location.test && testLocation
        ? testLocation.name
        : location.fallback && usualSpot
          ? profile.routeFrom
          : nearbyName(mySpot)),
    spot: mySpot,
  };

  // The time I need to be at / leave Unitec: my search, else my own lift request, else any time
  const riderAt = searchAt?.toISOString();

  // Riding: drivers on my way who can still take me (seats, their extra-time limit, request
  // cutoff) and, if I've asked for a lift, whose time at Unitec suits mine.
  const drivers =
    role === 'riding'
      ? upcoming(rides).filter(
          (r) =>
            !isMyRide(r) &&
            !r.cancelled &&
            onDriversWay(routes, r, myTrip) &&
            (myRequest(r) || canJoin(routes, r, myStop, now, seatsLeft(r)).ok) &&
            (!riderAt || timeFits(direction, r.departAt, riderAt)),
        )
      : [];
  // Driving: riders on my way whose time suits my ride (or the searched time); with no
  // ride and no time chosen, anyone asking for today
  const driverAt = myRide?.departAt ?? searchAt?.toISOString();
  const today = new Date(now).toDateString();
  const riders =
    role === 'driving'
      ? upcoming(needs).filter(
          (n) =>
            !isMyNeed(n) &&
            onDriversWay(routes, myTrip, n) &&
            (driverAt
              ? timeFits(direction, driverAt, n.departAt)
              : new Date(n.departAt).toDateString() === today),
        )
      : [];

  // Riding: drivers leaving from the same spot share one pin with a count (otherwise one would
  // hide under the other); tapping it lists them
  const spotKey = (c: Coord) => `${c.latitude.toFixed(4)},${c.longitude.toFixed(4)}`;
  const driverGroups: Ride[][] = [];
  for (const r of drivers) {
    const g = driverGroups.find((x) => spotKey(x[0].spot) === spotKey(r.spot));
    if (g) g.push(r);
    else driverGroups.push([r]);
  }
  const selectedGroup = driverGroups.find(
    (g) => g.length > 1 && `spot:${spotKey(g[0].spot)}` === selectedId,
  );
  const selectedRide = drivers.find((r) => r.id === selectedId);
  // The shared pin a selected ride belongs to, so the map highlights it and "back" returns to it
  const rideGroupId =
    selectedRide && driverGroups.some((g) => g.length > 1 && g.includes(selectedRide))
      ? `spot:${spotKey(selectedRide.spot)}`
      : null;
  const selectedNeed = riders.find((n) => n.id === selectedId);
  const ownPost = role === 'driving' ? myRide : myNeed;

  // Driving: riders on my ride (accepted, and requests still waiting) with their pickup spots
  const myRiders =
    role === 'driving' && myRide
      ? [
          ...acceptedStops(myRide).map((st) => ({ ...st, accepted: true })),
          ...freshPending(routes, myRide, now).flatMap((p) =>
            p.stop ? [{ ...p.stop, accepted: false }] : [],
          ),
        ].map((st) => ({ ...st, pinId: `${st.accepted ? 'rider' : 'ask'}:${st.memberId}` }))
      : [];
  const selectedRider = myRiders.find((p) => p.pinId === selectedId);

  const pins: MapPin[] = [
    {
      id: CAMPUS_PIN_ID,
      kind: 'campus',
      coordinate: CAMPUS.coord,
      mine: false,
      title: CAMPUS.fullName,
    },
    ownPost
      ? {
          id: ownPost.id,
          kind: role === 'driving' ? 'driver' : 'rider',
          coordinate: ownPost.spot,
          mine: true,
          title: role === 'driving' ? 'Your ride' : 'Your request',
        }
      : { id: ME_PIN_ID, kind: 'me', coordinate: mySpot, mine: true, title: 'Your spot' },
    // Dev: keep the test location visible even when your own post sets the spot
    ...(ownPost && location.test
      ? [
          {
            id: ME_PIN_ID,
            kind: 'me' as const,
            coordinate: hereSpot,
            mine: true,
            title: 'Test location',
          },
        ]
      : []),
    ...driverGroups.map((g) => {
      const statuses = g.map((r) => riderStatus(routes, r, now, myStop));
      return g.length === 1
        ? {
            id: g[0].id,
            kind: 'driver' as const,
            coordinate: g[0].spot,
            mine: false,
            title: `${g[0].driver.name} · ${DIRECTION_LABEL[g[0].direction]}`,
            status: statuses[0],
          }
        : {
            id: `spot:${spotKey(g[0].spot)}`,
            kind: 'driver' as const,
            coordinate: g[0].spot,
            mine: false,
            title: `${g.length} rides from ${g[0].place}`,
            count: g.length,
            // The pin takes the most useful status among them: my seat first, then open seats
            status:
              (['accepted', 'requested', 'available'] as const).find((st) =>
                statuses.includes(st),
              ) ?? statuses[0],
          };
    }),
    // Driving: people on my ride, at their pickup spots (accepted ones outlined like my own pins)
    ...myRiders.map((p) => ({
      id: p.pinId,
      kind: 'rider' as const,
      coordinate: p.spot,
      mine: p.accepted,
      title: `${memberName(p.memberId)} · ${p.accepted ? 'riding with you' : 'wants to join'}`,
    })),
    ...riders.map((n) => ({
      id: n.id,
      kind: 'rider' as const,
      coordinate: n.spot,
      mine: false,
      title: `${n.rider.name} · needs a lift`,
    })),
  ];

  // Driving: always show my route. Riding: show the selected driver's route.
  // The route on real roads: mine (with my riders) when driving; the selected driver's,
  // through my pickup, when riding
  const route =
    role === 'driving'
      ? rideLine(
          routes,
          myRide ?? { direction, spot: mySpot, departAt: new Date(now).toISOString() },
          myRide
            ? [
                ...acceptedStops(myRide),
                ...(selectedRider && !selectedRider.accepted ? [selectedRider] : []),
              ]
            : [],
        )
      : selectedRide
        ? rideLine(routes, selectedRide, [
            ...acceptedStops(selectedRide),
            ...(myRequest(selectedRide) ? [] : [myStop]),
          ])
        : undefined;
  const allPoints: Coord[] = [
    mySpot,
    ...(location.test ? [hereSpot] : []),
    CAMPUS.coord,
    ...drivers.map((r) => r.spot),
    ...riders.map((n) => n.spot),
    ...myRiders.map((p) => p.spot),
  ];

  // What the filter button shows while closed, so it's clear what the map is filtered to
  // The time actually used: a rider without a chosen time is matched to their lift request's
  const shownAt = searchAt;
  const filterDetail =
    role === 'driving' && myRide
      ? `${formatDay(myRide.departAt)} · ${formatTime(myRide.departAt)}`
      : `${
          shownAt
            ? `${formatDay(shownAt.toISOString())} ${formatTime(shownAt.toISOString())}`
            : role === 'riding'
              ? 'Any time'
              : 'Today'
        } · ${myStop.place}`;

  const top = topInset;
  // iOS draws the page under its see-through tab bar, so leave room for it. Android's tab bar
  // sits below the page (and the system bar below that), so only a small gap is needed.
  const bottom =
    Platform.OS === 'android' ? Spacing.three : insets.bottom + BottomTabInset + Spacing.two;

  // Frame pins in the gap between the cards; if the cards nearly fill the screen,
  // shrink the padding so at least a strip of map stays usable.
  const padTop = top + overlayH.top + Spacing.four;
  const padBottom = bottom + overlayH.bottom + Spacing.four;
  const squeeze = Math.min(1, (screenH - 160) / (padTop + padBottom));
  // A tapped pin: zoom in to street level and keep the pin in the middle of the map still
  // visible between the cards (instead of re-framing every pin). The area is worked out for the
  // whole map, so it fits exactly with no padding.
  const focus = pins.find((p) => p.id === selectedId)?.coordinate ?? selectedRide?.spot;
  const focusArea = (() => {
    if (!focus || !mapSize) return null;
    const visibleTop = top + overlayH.top;
    const visibleBottom = mapSize.h - (bottom + overlayH.bottom);
    // How far below the map's centre the pin should sit (points)
    const dy = (visibleTop + Math.max(visibleTop, visibleBottom)) / 2 - mapSize.h / 2;
    // Degrees of latitude per point at this zoom (Web Mercator)
    const k = (FOCUS_WIDTH / mapSize.w) * Math.cos((focus.latitude * Math.PI) / 180);
    const centre = focus.latitude + dy * k;
    const halfH = (mapSize.h / 2) * k;
    return [
      { latitude: centre - halfH, longitude: focus.longitude - FOCUS_WIDTH / 2 },
      { latitude: centre + halfH, longitude: focus.longitude + FOCUS_WIDTH / 2 },
    ];
  })();
  const fitTo = focusArea ?? allPoints;
  const mapPadding = focusArea
    ? { top: 0, bottom: 0, left: 0, right: 0 }
    : {
        top: Math.round(padTop * squeeze),
        bottom: Math.round(padBottom * squeeze),
        left: 40,
        right: 40,
      };

  return (
    <View
      style={[styles.container, { backgroundColor: theme.background }]}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setMapSize((m) => (m && m.w === w && m.h === h ? m : { w, h }));
      }}>
      <RidesMap
        pins={pins}
        selectedId={rideGroupId ?? selectedId}
        onSelect={setSelectedId}
        route={route}
        fitTo={fitTo}
        padding={mapPadding}
        // Bottom-left, beside the centred rides button and clear of the 🔔 on the right
        attribution={{ bottom: bottom + 2 }}
      />

      {/* Top overlay: role, direction and what's matched */}
      <View
        style={[styles.overlay, { top }]}
        pointerEvents="box-none"
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          setOverlayH((o) => (o.top === h ? o : { ...o, top: h }));
        }}>
        <View style={[styles.topColumn, styles.topWidth]}>
          <ModeSwitch
            floating
            onChange={() => {
              setSelectedId(null);
              setEditingTime(false);
            }}
          />
          <FilterButton
            open={filterOpen}
            title={`${direction === 'toCampus' ? 'To' : 'From'} ${CAMPUS.name}`}
            detail={filterDetail}
            onPress={() => {
              setFilterOpen((o) => !o);
              setEditingTime(false);
            }}
          />
        </View>
        {filterOpen ? (
          <Card style={[styles.topCard, styles.shadow, styles.filterCard]}>
            <View style={styles.filterPanelInCard}>
              <View style={styles.filterRow}>
                <Segmented
                  small
                  options={[
                    { value: 'toCampus', label: `To ${CAMPUS.name}` },
                    { value: 'fromCampus', label: `From ${CAMPUS.name}` },
                  ]}
                  value={direction}
                  onChange={(d) => setFilter({ direction: d })}
                />
              </View>
              <SearchBar
                place={myStop.place}
                direction={direction}
                role={role}
                at={shownAt}
                // A posted ride fixes the driver's start; the spot only matters without one
                showSpot={role === 'riding' || !myRide}
                rideLabel={
                  role === 'driving' && myRide
                    ? `${formatDay(myRide.departAt)} · ${formatTripTime(myRide)}`
                    : undefined
                }
                onSpot={() => setPickingSpot(true)}
                onTime={() => {
                  // Drivers: opening the picker applies its suggested time, so what it shows is
                  // what's used. Riders keep Any time until they choose "Set a time".
                  if (role === 'driving' && !editingTime && !searchAt)
                    setFilter({ at: defaultSearchTime(direction, now) });
                  setEditingTime(!editingTime);
                }}
              />
              {editingTime ? (
                <TimePanel
                  direction={direction}
                  role={role}
                  value={searchAt}
                  now={now}
                  onChange={(d) => setFilter({ at: d })}
                />
              ) : null}
              {__DEV__ ? (
                <Pressable onPress={() => setPickingTest(true)} hitSlop={6}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {testLocation
                      ? `🧪 Test location: ${testLocation.name} · `
                      : '🧪 Set test location'}
                    {testLocation ? (
                      <ThemedText
                        type="small"
                        themeColor="primary"
                        onPress={() => setTestLocation(null)}>
                        Use real location
                      </ThemedText>
                    ) : null}
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          </Card>
        ) : null}
      </View>

      {pickingSpot && (
        <SpotPicker
          value={searchSpot ?? { place: myStop.place, pinned: mySpot }}
          onDone={(v) => {
            setFilter({ spot: v });
            setPickingSpot(false);
            setSelectedId(null);
          }}
          onClose={() => setPickingSpot(false)}
          label={
            role === 'driving'
              ? direction === 'toCampus'
                ? 'Where you’re leaving from'
                : 'Where you’re heading'
              : direction === 'toCampus'
                ? 'Where you’ll be picked up'
                : 'Where you’re heading'
          }
          direction={direction}
          showRoute={false}
          usual={profile.routeFrom}
          fallback={hereSpot}
        />
      )}

      {pickingTest && (
        <SpotPicker
          value={{ place: testLocation?.name ?? '', pinned: testLocation?.coord ?? hereSpot }}
          onDone={(v) => {
            setTestLocation({ name: v.place, coord: spotCoord(v, hereSpot) });
            setPickingTest(false);
          }}
          onClose={() => setPickingTest(false)}
          label="🧪 Test location"
          direction={direction}
          showRoute={false}
          usual={profile.routeFrom}
          fallback={hereSpot}
        />
      )}

      {/* Bottom overlay: selected pin, or next trip + actions */}
      <View
        style={[styles.overlay, { bottom }]}
        pointerEvents="box-none"
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          setOverlayH((o) => (o.bottom === h ? o : { ...o, bottom: h }));
        }}>
        {selectedId === CAMPUS_PIN_ID ? (
          <InfoCard
            title={`🎓 ${CAMPUS.fullName}`}
            body="Every Uniwaka trip goes to or from here."
          />
        ) : selectedRider && myRide ? (
          selectedRider.accepted ? (
            <InfoCard
              title={`🙋 ${memberName(selectedRider.memberId)} · riding with you`}
              body={(() => {
                const at = planRide(routes, myRide, acceptedStops(myRide)).stops.find(
                  (st) => st.memberId === selectedRider.memberId,
                )?.at;
                const what = myRide.direction === 'toCampus' ? 'pickup' : 'drop-off';
                return `${formatDay(myRide.departAt)}, ${what}${at ? ` about ${formatTime(at.toISOString())}` : ''} at ${selectedRider.place}.`;
              })()}
            />
          ) : (
            <View style={styles.shadow}>
              <RequestCard ride={myRide} only={selectedRider.memberId} withRide />
            </View>
          )
        ) : selectedId === ME_PIN_ID ? (
          <InfoCard
            title="📍 Your spot"
            body={
              role === 'riding'
                ? 'Drivers are matched if picking you up here is on their way.'
                : 'Riders are matched if they’re on your way from here.'
            }
          />
        ) : ownPost && selectedId === ownPost.id ? (
          'seatsTotal' in ownPost ? (
            <View style={styles.shadow}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.caption}>
                Your ride · the dashed line is your route
              </ThemedText>
              <RideCard ride={ownPost} />
            </View>
          ) : (
            <OwnNeed need={ownPost} onDone={() => setSelectedId(null)} />
          )
        ) : selectedGroup ? (
          <RideList
            drivers={selectedGroup}
            rider={myStop}
            riderAt={riderAt}
            direction={direction}
            open
            onToggle={() => setSelectedId(null)}
            onSelect={setSelectedId}
          />
        ) : selectedRide ? (
          <SelectedRide
            ride={selectedRide}
            rider={myStop}
            onBack={() => setSelectedId(rideGroupId)}
          />
        ) : selectedNeed ? (
          <SelectedNeed
            need={selectedNeed}
            start={{ place: myStop.place, spot: mySpot }}
            detour={
              routes.min(myTrip.spot, selectedNeed.spot) +
              routes.min(selectedNeed.spot, endpoints(myTrip)[1]) -
              routes.min(...endpoints(myTrip))
            }
            onDone={() => setSelectedId(null)}
          />
        ) : sheet === 'rides' && role === 'riding' ? (
          <RideList
            drivers={drivers}
            rider={myStop}
            riderAt={riderAt}
            direction={direction}
            open
            onToggle={() => setSheet(null)}
            onSelect={setSelectedId}
          />
        ) : (
          <View style={styles.bottomRow}>
            {/* Balances the bell on the right, so the main button sits in the middle */}
            <View style={styles.bellSpace} />
            <View style={styles.bottomCenter}>
              {role === 'riding' ? (
                <Pill
                  label={
                    drivers.length
                      ? `🚗 ${drivers.length} ride${drivers.length === 1 ? '' : 's'}`
                      : '🙋 Ask for a lift'
                  }
                  strong
                  onPress={() => setSheet('rides')}
                />
              ) : (
                <Pill
                  label="🚗 Offer a ride"
                  strong
                  onPress={() =>
                    router.push({
                      pathname: '/offer',
                      params: {
                        direction,
                        ...(searchAt && !myRide ? { at: searchAt.toISOString() } : {}),
                        ...(searched && searchSpot
                          ? {
                              place: myStop.place,
                              lat: String(mySpot.latitude),
                              lng: String(mySpot.longitude),
                            }
                          : {}),
                      },
                    })
                  }
                />
              )}
            </View>
            <NotificationsBell />
          </View>
        )}
      </View>
    </View>
  );
}

function InfoCard({ title, body }: { title: string; body: string }) {
  return (
    <Card style={styles.shadow}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {body}
      </ThemedText>
    </Card>
  );
}

function OwnNeed({ need, onDone }: { need: RideNeed; onDone: () => void }) {
  const { cancelNeed } = useRides();
  const { from, to } = routeOf(need);
  return (
    <Card style={styles.shadow}>
      <ThemedText type="smallBold">
        🙋 Your request · {formatDay(need.departAt)} · {formatTripTime(need)}
      </ThemedText>
      <ThemedText type="small">
        {from} → {to}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Drivers whose route passes {need.place} can see this and offer you a lift.
      </ThemedText>
      <Button
        variant="danger"
        label="Cancel request"
        onPress={() => {
          cancelNeed(need.id);
          onDone();
        }}
      />
    </Card>
  );
}

/**
 * A tapped driver (Rider view): one compact card, so most of the map stays visible. When, route,
 * who's driving, my pickup time and the seat action; "Details" opens the full ride page.
 */
function SelectedRide({ ride, rider, onBack }: { ride: Ride; rider: Stop; onBack: () => void }) {
  const theme = useTheme();
  const { now, routes, requestSeat, cancelMyRequest } = useRides();
  const [busy, setBusy] = useState(false);
  const req = myRequest(ride);
  // Once asked, the pickup I asked for; before that, the spot I'm searching from
  const pickup = req?.pickup ?? { place: rider.place, spot: rider.spot };
  const left = seatsLeft(ride);
  const join = canJoin(routes, ride, { memberId: ME, ...pickup }, now, left);
  const first = ride.driver.name.split(' ')[0];
  const stopAt = join.ok ? join.stop?.at : undefined;
  const toCampus = ride.direction === 'toCampus';
  const status = riderStatus(routes, ride, now, { memberId: ME, ...pickup });
  const look = riderLook(status, theme, { seatsLeft: left });
  const { from, to } = routeOf(ride);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  return (
    <Card style={[styles.shadow, styles.selectedCard, look.card]}>
      <View style={styles.selectedNav}>
        <Pressable accessibilityRole="button" onPress={onBack} hitSlop={8}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            ‹ All rides
          </ThemedText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/ride/[id]', params: { id: ride.id } })}
          hitSlop={8}>
          <ThemedText type="smallBold" themeColor="primary">
            Details ›
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.selectedTop}>
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold">
            {formatDay(ride.departAt)} · {formatTripTime(ride)}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {from} → {to}
          </ThemedText>
        </View>
        <View style={[styles.badge, { backgroundColor: look.badge.bg }]}>
          <ThemedText type="small" style={{ color: look.badge.fg, fontWeight: 700 }}>
            {status === 'closed' && !req ? 'Closed' : look.label}
          </ThemedText>
        </View>
      </View>

      <View style={styles.selectedDriver}>
        <Avatar name={ride.driver.name} size={32} />
        <ThemedText type="small" style={{ flex: 1 }} numberOfLines={1}>
          <ThemedText type="small" themeColor="textSecondary">
            Driver{' '}
          </ThemedText>
          <ThemedText type="smallBold">{ride.driver.name}</ThemedText>
        </ThemedText>
      </View>

      {stopAt ? (
        <ThemedText type="small">
          🕐 {toCampus ? 'Pickup' : 'Drop-off'} ~{formatTime(stopAt.toISOString())} at{' '}
          {pickup.place}
          {!req ? (
            <ThemedText type="small" themeColor="textSecondary">
              {' '}
              · requests close {formatTime(join.cutoff.toISOString())}
            </ThemedText>
          ) : null}
        </ThemedText>
      ) : null}

      {req?.status === 'accepted' ? (
        <ChatButton ride={ride} />
      ) : req ? (
        <View style={styles.requested}>
          <ThemedText type="small" style={{ flex: 1 }}>
            ⏳ Request sent · waiting for {first}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => run(() => cancelMyRequest(ride.id))}
            hitSlop={8}>
            <ThemedText type="smallBold" themeColor="danger">
              Withdraw
            </ThemedText>
          </Pressable>
        </View>
      ) : (
        <Button
          label={
            busy
              ? 'Sending…'
              : join.ok
                ? 'Request a seat'
                : join.reason === 'closed'
                  ? 'Requests closed'
                  : join.reason === 'too-far'
                    ? `Too far off ${first}’s way`
                    : 'Ride is full'
          }
          disabled={!join.ok || busy}
          onPress={() => run(() => requestSeat(ride.id, pickup))}
        />
      )}
    </Card>
  );
}

function SelectedNeed({
  need,
  start,
  detour,
  onDone,
}: {
  need: RideNeed;
  /** Where my ride would start (to Unitec) or end (from Unitec) */
  start: { place: string; spot: Coord };
  /** Extra minutes picking them up adds to my drive */
  detour: number;
  onDone: () => void;
}) {
  const { offerLift } = useRides();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const { from, to } = routeOf(need);

  return (
    <Card style={[styles.shadow, { borderLeftWidth: 4, borderLeftColor: theme.rider }]}>
      <View style={styles.needHeader}>
        <Avatar name={need.rider.name} size={36} />
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold">{need.rider.name} needs a lift</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {formatDay(need.departAt)} · {formatTripTime(need)} ·{' '}
            {detour < 1 ? 'right on your way' : `~${Math.round(detour)} min detour`}
          </ThemedText>
        </View>
      </View>
      <ThemedText type="small">
        {from} → {to} · meet at {meetingPoint(need)}
      </ThemedText>
      <Button
        label={busy ? 'Offering…' : `Offer ${need.rider.name.split(' ')[0]} a lift`}
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          const rideId = await offerLift(need.id, start);
          setBusy(false);
          if (!rideId) return;
          onDone();
          router.push({ pathname: '/ride/[id]', params: { id: rideId } });
        }}
      />
    </Card>
  );
}

const t = (d: Date) => formatTime(d.toISOString());

/**
 * Riders: "Arrive by 9:00 am · Tomorrow" / "Leave after 4:30 pm · Today" / "Any time".
 * Drivers: "Arrive 9:00 am · Tomorrow" / "Leave 4:30 pm · Fri, 20 Nov" / "Today" (nothing chosen).
 */
function timeLabel(direction: Direction, at: Date | null, role: Role = 'riding') {
  if (!at) return role === 'riding' ? 'Any time' : 'Today';
  const verb =
    role === 'riding'
      ? direction === 'toCampus'
        ? 'Arrive by'
        : 'Leave after'
      : direction === 'toCampus'
        ? 'Arrive'
        : 'Leave';
  return `${verb} ${t(at)} · ${formatDay(at.toISOString())}`;
}

/** Rider search: where I'll be and when. Tapping opens the spot picker or the time panel. */
function SearchBar({
  place,
  direction,
  role,
  at,
  showSpot,
  rideLabel,
  onSpot,
  onTime,
}: {
  place: string;
  direction: Direction;
  role: Role;
  at: Date | null;
  showSpot: boolean;
  /** The driver's ride being shown, e.g. "Tomorrow · Arrive 9:00 am" */
  rideLabel?: string;
  onSpot: () => void;
  onTime: () => void;
}) {
  const theme = useTheme();
  const field = (icon: string, text: string, onPress: () => void, label: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.searchField,
        { backgroundColor: theme.backgroundSelected, opacity: pressed ? 0.7 : 1 },
      ]}>
      <ThemedText type="small">{icon}</ThemedText>
      <ThemedText type="small" numberOfLines={1} style={{ flex: 1 }}>
        {text}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        ▾
      </ThemedText>
    </Pressable>
  );
  return (
    <View style={styles.searchRow}>
      {showSpot
        ? field(
            '📍',
            place,
            onSpot,
            `${role === 'driving' ? (direction === 'toCampus' ? 'Start' : 'Destination') : direction === 'toCampus' ? 'Pickup spot' : 'Drop-off spot'}: ${place}. Change`,
          )
        : null}
      {field(
        rideLabel ? '🚗' : '🕐',
        rideLabel ?? timeLabel(direction, at, role),
        onTime,
        `When: ${rideLabel ?? timeLabel(direction, at, role)}. Change`,
      )}
    </View>
  );
}

/** Pick the day and time to search for; changes apply straight away. */
function TimePanel({
  direction,
  role,
  value,
  now,
  onChange,
}: {
  direction: Direction;
  role: Role;
  value: Date | null;
  now: number;
  onChange: (d: Date | null) => void;
}) {
  const firstDay = new Date(now);
  firstDay.setHours(0, 0, 0, 0);
  const lastDay = new Date(firstDay);
  lastDay.setDate(lastDay.getDate() + 14);
  // Without a time yet, start from the next common class time
  const start = value ?? defaultSearchTime(direction, now);
  // Riders can search any time (no time filter); drivers always pick a day for their ride
  const anyTime = role === 'riding' && !value;
  return (
    <View style={styles.timePanel}>
      {role === 'riding' ? (
        <Segmented
          small
          options={[
            { value: 'any', label: 'Any time' },
            { value: 'set', label: 'Set a time' },
          ]}
          value={anyTime ? 'any' : 'set'}
          onChange={(v) => onChange(v === 'any' ? null : start)}
        />
      ) : null}
      {anyTime ? null : (
        <WhenPicker
          value={start}
          onChange={onChange}
          minimumDate={firstDay}
          maximumDate={lastDay}
          timeLabel={
            role === 'driving'
              ? direction === 'toCampus'
                ? `Arrive at ${CAMPUS.name}`
                : `Leave ${CAMPUS.name}`
              : direction === 'toCampus'
                ? `Arrive at ${CAMPUS.name} by`
                : `Leave ${CAMPUS.name} after`
          }
        />
      )}
    </View>
  );
}

/** The same day as `d`, at the usual time for `direction` (8:30 am to Unitec, 4:30 pm home). */
function sameDayAt(d: Date, direction: Direction) {
  const next = new Date(d);
  next.setHours(direction === 'toCampus' ? 8 : 16, 30, 0, 0);
  return next;
}

/** 8:30 am (to Unitec) or 4:30 pm (from Unitec), today if still ahead, otherwise tomorrow. */
function defaultSearchTime(direction: Direction, now: number) {
  const d = new Date(now);
  d.setHours(direction === 'toCampus' ? 8 : 16, 30, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d;
}

/**
 * Matching rides as a list, soonest first: when, pickup time, extra minutes for the driver and
 * seats. Tapping one selects it on the map. When nothing matches, offers to ask for a lift with
 * the same spot and time.
 */
function RideList({
  drivers,
  rider,
  riderAt,
  direction,
  open,
  onToggle,
  onSelect,
}: {
  drivers: Ride[];
  rider: Stop;
  riderAt: string | undefined;
  direction: Direction;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  const theme = useTheme();
  const { now, routes } = useRides();
  const swipe = useSwipeDown(onToggle);
  const ask = () =>
    router.push({
      pathname: '/offer',
      params: {
        mode: 'need',
        direction,
        place: rider.place,
        lat: String(rider.spot.latitude),
        lng: String(rider.spot.longitude),
        ...(riderAt ? { at: riderAt } : {}),
      },
    });

  if (drivers.length === 0) {
    return (
      <Card style={[styles.shadow, styles.list]}>
        <ThemedText type="smallBold">No drivers fit yet</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Nobody {direction === 'toCampus' ? 'going to' : 'leaving'} {CAMPUS.name}
          {riderAt
            ? ` around ${t(new Date(riderAt))} ${formatDay(riderAt).toLowerCase()}`
            : ''}{' '}
          passes {rider.place}. Ask for a lift and drivers on your way will see you.
        </ThemedText>
        <Button label="🙋 Ask for a lift" onPress={ask} />
      </Card>
    );
  }

  return (
    <Reanimated.View style={[styles.sheetWrap, swipe.style]}>
      <Card style={[styles.shadow, styles.list]}>
        {/* Pull the handle or the title down to close, like a standard bottom sheet */}
        <GestureDetector gesture={swipe.gesture}>
          <View style={styles.sheetTop}>
            <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />
            <View style={styles.listHeader}>
              <ThemedText type="smallBold" style={{ flex: 1 }}>
                {drivers.length === 1 ? '1 ride passes' : `${drivers.length} rides pass`}{' '}
                {rider.place}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close the ride list"
                onPress={onToggle}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.closeBtn,
                  { backgroundColor: theme.backgroundSelected, opacity: pressed ? 0.7 : 1 },
                ]}>
                <ThemedText type="smallBold" style={styles.closeIcon}>
                  ✕
                </ThemedText>
              </Pressable>
            </View>
          </View>
        </GestureDetector>
        {open ? (
          <ScrollView style={styles.listScroll} nestedScrollEnabled>
            {drivers.map((r, i) => {
              const mine = myRequest(r);
              const join = canJoin(routes, r, rider, now, seatsLeft(r));
              const stopAt = join.ok ? join.stop?.at : undefined;
              const added = join.ok ? Math.round(join.plan.totalMin - join.plan.directMin) : 0;
              const left = seatsLeft(r);
              return (
                <Pressable
                  key={r.id}
                  accessibilityRole="button"
                  onPress={() => onSelect(r.id)}
                  style={({ pressed }) => [
                    styles.listRow,
                    i > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderColor: theme.border,
                    },
                    pressed && { opacity: 0.6 },
                  ]}>
                  <Avatar name={r.driver.name} size={32} />
                  <View style={{ flex: 1 }}>
                    <ThemedText type="smallBold" numberOfLines={2}>
                      {r.driver.name.split(' ')[0]} · {formatDay(r.departAt)} · {formatTripTime(r)}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                      {mine
                        ? mine.status === 'accepted'
                          ? '✓ You’re riding'
                          : 'Request sent'
                        : stopAt
                          ? `${direction === 'toCampus' ? 'Pickup' : 'Drop-off'} ~${t(stopAt)}${added > 0 ? ` · +${added} min for them` : ''}`
                          : `From ${r.place}`}
                    </ThemedText>
                  </View>
                  <ThemedText type="small" themeColor="textSecondary">
                    {left} seat{left === 1 ? '' : 's'}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        <Pressable accessibilityRole="button" onPress={ask}>
          <ThemedText type="small" themeColor="primary">
            None suit you? 🙋 Ask for a lift
          </ThemedText>
        </Pressable>
      </Card>
    </Reanimated.View>
  );
}

/** Opens the filters; while closed it shows what the map is filtered to. */
function FilterButton({
  open,
  title,
  detail,
  onPress,
}: {
  open: boolean;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`Filters: ${title}, ${detail}. ${open ? 'Close' : 'Change'}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.filterButton,
        {
          backgroundColor: open ? theme.primarySoft : theme.backgroundElement,
          opacity: pressed ? 0.7 : 1,
        },
      ]}>
      <ThemedText style={styles.filterIcon}>🔍</ThemedText>
      <View style={{ flex: 1 }}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {detail}
        </ThemedText>
      </View>
      <ThemedText type="smallBold" themeColor="primary">
        {open ? 'Done' : 'Change'}
      </ThemedText>
    </Pressable>
  );
}

/** A single rounded button floating over the map. */
function Pill({
  label,
  onPress,
  strong,
}: {
  label: string;
  onPress: () => void;
  strong?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: strong ? theme.primary : theme.backgroundElement,
          opacity: pressed ? 0.8 : 1,
        },
      ]}>
      <ThemedText
        type="smallBold"
        numberOfLines={1}
        style={{ color: strong ? theme.primaryText : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  stack: {
    gap: Spacing.two,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  topCard: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.one,
  },
  shadow: {
    width: '100%',
    maxWidth: MaxContentWidth,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
    borderRadius: Spacing.three,
  },
  caption: {
    marginBottom: Spacing.one,
    marginLeft: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  needHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
    paddingVertical: 4,
    borderRadius: 16,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
  topWidth: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  filterCard: {
    marginTop: Spacing.two,
  },
  filterPanelInCard: {
    gap: Spacing.two,
  },
  filterPanel: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  bottomRow: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  bellSpace: {
    width: BELL_SIZE,
  },
  topColumn: {
    gap: Spacing.two,
  },
  filterIcon: {
    fontSize: 18,
  },
  selectedCard: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.two,
  },
  selectedNav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  selectedTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  selectedDriver: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  requested: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingTop: Spacing.one,
  },
  // Standard round, icon-only close button (as on iOS / Android sheets)
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: {
    fontSize: 14,
    lineHeight: 16,
  },
  sheetWrap: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  sheetTop: {
    gap: Spacing.two,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
  },
  bottomCenter: {
    flex: 1,
    alignItems: 'center',
    gap: Spacing.two,
  },
  filterRow: {
    marginTop: Spacing.two,
  },
  pills: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.two,
    alignItems: 'center',
  },
  // Same height as the 🔔 so the bottom row lines up
  pill: {
    minHeight: BELL_SIZE,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
    maxWidth: '100%',
  },
  searchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  searchField: {
    flexGrow: 1,
    flexBasis: 220,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  timePanel: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  list: {
    gap: Spacing.two,
  },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  listScroll: {
    maxHeight: 190,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
});
