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
import { PickupAddress } from '@/components/pickup-address';
import { RequestCard } from '@/components/request-card';
import {
  DriverTrip,
  DriverTripCard,
  RiderTrip,
  RiderTripCard,
  tripDue,
} from '@/components/trip-view';
import { RideCard, riderLook } from '@/components/ride-card';
import { ModeSwitch } from '@/components/mode-switch';
import { BELL_SIZE, NotificationsBell, useHideBell } from '@/components/notifications';
import { RidesMap } from '@/components/rides-map';
import { useTopInset } from '@/components/screen';
import type { MapPin } from '@/components/rides-map.types';
import { FilterPage, sameDayAt, type Filter } from '@/components/filter-page';
import { SpotPicker, spotCoord } from '@/components/spot-picker';
import { useSwipeDown } from '@/components/swipe-down';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card } from '@/components/ui';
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
import { isFresh, useLive } from '@/store/live';
import { useMode, type Mode } from '@/store/mode';
import { formatDay, formatTime, formatTripTime } from '@/utils/format';
import { boundsOf } from '@/utils/geo';
import {
  acceptedStops,
  canJoin,
  freshPending,
  planRide,
  rideLine,
  routeEnds,
  timeFits,
  type Stop,
} from '@/utils/timing';

type Role = Mode;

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
  const [filterOpen, setFilterOpen] = useState(false);
  const [sheet, setSheet] = useState<'rides' | null>(null);
  // The live trip view (driver's trip, or a rider following their driver)
  const [tripOpen, setTripOpen] = useState(false);
  const { sharing, liveTrip, myPosition } = useLive();

  // Home places its own 🔔 in the bottom row (lined up with the main button), so the floating one
  // used on other tabs is hidden here
  useHideBell(true);

  if (!profile) return null;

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

  /**
   * Everything the map shows for a set of filters: my reference ride or spot, and who matches.
   * Used for the map itself and to preview a search ("Show 5 rides") before it's applied.
   */
  const matchFor = (f: Filter) => {
    const { direction, spot: searchSpot, at: searchAt } = f;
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
    return {
      direction,
      searchSpot,
      searchAt,
      myRide,
      myNeed,
      searched,
      mySpot,
      myTrip,
      myStop,
      riderAt,
      drivers,
      riders,
    };
  };
  const {
    direction,
    searchSpot,
    searchAt,
    myRide,
    myNeed,
    searched,
    mySpot,
    myTrip,
    myStop,
    riderAt,
    drivers,
    riders,
  } = matchFor(filters[role]);

  // A trip happening now, whatever the filters: driving, the ride I'm sharing or one due to
  // start; riding, an accepted ride whose driver is sharing their position
  const tripRide =
    role === 'driving'
      ? (rides.find((r) => r.id === sharing) ??
        rides.find((r) => isMyRide(r) && tripDue(routes, r, now)))
      : // Riding: my accepted ride once its driver is sharing, or around its time even if they
        // haven't started (or their position has paused), so the rider always sees their trip
        rides.find(
          (r) =>
            !isMyRide(r) &&
            !r.cancelled &&
            myRequest(r)?.status === 'accepted' &&
            (liveTrip(r.id) || tripDue(routes, r, now)),
        );

  // What the rider's trip button says: on the way, paused, or not started yet
  const riderTripLabel = (r: Ride) => {
    const first = r.driver.name.split(' ')[0];
    const live = liveTrip(r.id);
    if (isFresh(live, now)) return `🚗 ${first} is on the way`;
    if (live) {
      const mins = Math.max(2, Math.round((now - new Date(live.updatedAt).getTime()) / 60_000));
      return `🚗 ${first} · last seen ${mins} min ago`;
    }
    return `🕐 Ride with ${first} · ${formatTripTime(r)}`;
  };

  // The trip header's second line: the time at Unitec and what's happening now
  const tripDetail = (r: Ride) => {
    const when = formatTripTime(r);
    const live = liveTrip(r.id);
    const done = live?.doneRiders ?? [];
    if (role === 'driving') {
      const next = planRide(routes, r, acceptedStops(r)).stops.find(
        (st) => !done.includes(st.memberId),
      );
      const verb = r.direction === 'toCampus' ? 'pick up' : 'drop off';
      return next
        ? `${when} · Next: ${verb} ${memberName(next.memberId).split(' ')[0]}`
        : `${when} · Next: ${r.direction === 'toCampus' ? CAMPUS.name : r.place}`;
    }
    if (done.includes(ME)) return `${when} · You’re on board`;
    return `${when} · ${riderTripLabel(r).replace(/^\S+\s/, '')}`;
  };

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

  // During a trip the car is where the phone is, not at the ride's starting spot: my own car
  // (driving, while sharing) and other drivers sharing their position (riding)
  const myCar =
    role === 'driving' && myRide && sharing === myRide.id && myPosition ? myPosition : null;
  const carOf = (r: Ride) => {
    const live = liveTrip(r.id);
    return live && isFresh(live, now) ? live.spot : r.spot;
  };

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
          coordinate: myCar && ownPost.id === myRide?.id ? myCar : ownPost.spot,
          mine: true,
          title: myCar ? 'You (on the trip)' : role === 'driving' ? 'Your ride' : 'Your request',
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
            coordinate: carOf(g[0]),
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
  // A trip in progress: from where I am now, through the riders not picked up yet, to the end
  // (the position is rounded to about 100 m so the road path isn't fetched again every step)
  const liveRoute =
    myCar && myRide
      ? routes.line([
          {
            latitude: Math.round(myCar.latitude * 1000) / 1000,
            longitude: Math.round(myCar.longitude * 1000) / 1000,
          },
          ...planRide(routes, myRide, acceptedStops(myRide))
            .stops.filter((st) => !(liveTrip(myRide.id)?.doneRiders ?? []).includes(st.memberId))
            .map((st) => st.spot),
          routeEnds(myRide)[1],
        ])
      : null;
  const route = liveRoute
    ? liveRoute
    : role === 'driving'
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
  // A trip in progress takes over the map: only that trip's car, people, campus and route, so
  // no other ride or request on the map looks like a second trip
  const tripActive = Boolean(
    tripRide && (role === 'driving' ? sharing === tripRide.id : liveTrip(tripRide.id)),
  );
  const near100m = (c: Coord) => ({
    latitude: Math.round(c.latitude * 1000) / 1000,
    longitude: Math.round(c.longitude * 1000) / 1000,
  });
  let tripPins: MapPin[] = [];
  let tripRoute: Coord[] | undefined;
  if (tripActive && tripRide) {
    const [, end] = routeEnds(tripRide);
    const done = liveTrip(tripRide.id)?.doneRiders ?? [];
    const campusPin = pins[0];
    if (role === 'driving') {
      const stops = planRide(routes, tripRide, acceptedStops(tripRide)).stops;
      const car = myPosition ?? tripRide.spot;
      tripPins = [
        campusPin,
        {
          id: tripRide.id,
          kind: 'driver',
          coordinate: car,
          mine: true,
          title: 'You (on the trip)',
        },
        ...stops.map((st) => ({
          id: `rider:${st.memberId}`,
          kind: 'rider' as const,
          coordinate: st.spot,
          mine: !done.includes(st.memberId),
          title: memberName(st.memberId),
        })),
      ];
      tripRoute = routes.line([
        near100m(car),
        ...stops.filter((st) => !done.includes(st.memberId)).map((st) => st.spot),
        end,
      ]);
    } else {
      const car = carOf(tripRide);
      const pickup = myRequest(tripRide)?.pickup ?? { place: myStop.place, spot: myStop.spot };
      tripPins = [
        campusPin,
        {
          id: tripRide.id,
          kind: 'driver',
          coordinate: car,
          mine: false,
          title: tripRide.driver.name,
          status: 'accepted',
        },
        { id: ME_PIN_ID, kind: 'me', coordinate: pickup.spot, mine: true, title: pickup.place },
      ];
      tripRoute = routes.line(
        done.includes(ME) ? [near100m(car), end] : [near100m(car), pickup.spot, end],
      );
    }
  }
  const shownPins = tripActive ? tripPins : pins;
  const shownRoute = tripActive ? tripRoute : route;

  const allPoints: Coord[] = tripActive
    ? [...shownPins.map((p) => p.coordinate), ...boundsOf(shownRoute ?? [])]
    : [
        mySpot,
        ...(location.test ? [hereSpot] : []),
        CAMPUS.coord,
        ...drivers.map((r) => r.spot),
        ...riders.map((n) => n.spot),
        ...myRiders.map((p) => p.spot),
        // The drawn route too, so a road that bulges outside the pins isn't cut off
        ...boundsOf(route ?? []),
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
  const focus = shownPins.find((p) => p.id === selectedId)?.coordinate ?? selectedRide?.spot;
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
        pins={shownPins}
        selectedId={rideGroupId ?? selectedId}
        // During a trip, tapping the car opens the trip screen
        onSelect={(id) =>
          tripActive && tripRide && id === tripRide.id ? setTripOpen(true) : setSelectedId(id)
        }
        route={shownRoute}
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
        {tripActive && tripRide ? (
          // During a trip, one header replaces the mode switch and search: switching view or
          // searching mid-trip would only hide the trip
          <View style={[styles.topWidth, styles.tripTop]}>
            <TripHeader
              title={
                role === 'driving'
                  ? '🧭 On a trip'
                  : `🚗 On a trip with ${tripRide.driver.name.split(' ')[0]}`
              }
              detail={tripDetail(tripRide)}
              onOpen={() => setTripOpen(true)}
            />
            {/* The bottom row (and its 🔔) is the trip card now, so 🔔 sits up here */}
            <NotificationsBell />
          </View>
        ) : (
          <View style={[styles.topColumn, styles.topWidth]}>
            <ModeSwitch floating onChange={() => setSelectedId(null)} />
            <SearchPill
              text={`${direction === 'toCampus' ? 'To' : 'From'} ${CAMPUS.name} · ${filterDetail}`}
              direction={direction}
              onOpen={() => setFilterOpen(true)}
              onFlip={() =>
                setFilter({ direction: direction === 'toCampus' ? 'fromCampus' : 'toCampus' })
              }
            />
          </View>
        )}
      </View>

      {filterOpen ? (
        <FilterPage
          role={role}
          value={filters[role]}
          now={now}
          placeOf={(f) => matchFor(f).myStop.place}
          hasRide={(f) => Boolean(matchFor(f).myRide)}
          applyLabel={(f) => {
            const m = matchFor(f);
            const n = role === 'riding' ? m.drivers.length : m.riders.length;
            if (role === 'riding')
              return n ? `Show ${n} ride${n === 1 ? '' : 's'}` : 'Show map (no rides yet)';
            return n
              ? `Show ${n} rider${n === 1 ? '' : 's'}`
              : m.myRide
                ? 'Show my ride'
                : 'Show map';
          }}
          usual={profile.routeFrom}
          fallback={hereSpot}
          onApply={(f) => {
            setFilters((fs) => ({ ...fs, [role]: f }));
            setSelectedId(null);
            setFilterOpen(false);
          }}
          onClose={() => setFilterOpen(false)}
          footer={
            __DEV__ ? (
              <ThemedText type="small" themeColor="textSecondary">
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  onPress={() => {
                    setFilterOpen(false);
                    setPickingTest(true);
                  }}>
                  {testLocation ? `🧪 Test location: ${testLocation.name}` : '🧪 Set test location'}
                </ThemedText>
                {testLocation ? (
                  <ThemedText
                    type="small"
                    themeColor="primary"
                    onPress={() => setTestLocation(null)}>
                    {' '}
                    · Use real location
                  </ThemedText>
                ) : null}
              </ThemedText>
            ) : null
          }
        />
      ) : null}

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
        {tripActive && tripRide ? (
          // During a trip, the bottom shows the live trip itself instead of the main button
          role === 'driving' ? (
            <DriverTripCard ride={tripRide} onOpen={() => setTripOpen(true)} />
          ) : (
            <RiderTripCard ride={tripRide} onOpen={() => setTripOpen(true)} />
          )
        ) : selectedId === CAMPUS_PIN_ID ? (
          <InfoCard
            title={`🎓 ${CAMPUS.fullName}`}
            body="Every Uniwaka trip goes to or from here."
          />
        ) : selectedRider && myRide ? (
          selectedRider.accepted ? (
            <Card style={styles.shadow}>
              <ThemedText type="smallBold">
                🙋 {memberName(selectedRider.memberId)} · riding with you
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {(() => {
                  const at = planRide(routes, myRide, acceptedStops(myRide)).stops.find(
                    (st) => st.memberId === selectedRider.memberId,
                  )?.at;
                  const what = myRide.direction === 'toCampus' ? 'Pickup' : 'Drop-off';
                  return `${formatDay(myRide.departAt)} · ${what}${at ? ` about ${formatTime(at.toISOString())}` : ''}`;
                })()}
              </ThemedText>
              {/* Accepted, so the driver gets the full address and directions */}
              <PickupAddress place={selectedRider.place} spot={selectedRider.spot} />
            </Card>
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
              {tripRide ? (
                // A trip happening now takes over the main button, in either view
                <Pill
                  label={
                    role === 'driving'
                      ? sharing === tripRide.id
                        ? '🧭 Trip in progress'
                        : '▶ Start trip'
                      : riderTripLabel(tripRide)
                  }
                  strong
                  onPress={() => setTripOpen(true)}
                />
              ) : role === 'riding' ? (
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

      {tripOpen && tripRide ? (
        role === 'driving' ? (
          <DriverTrip ride={tripRide} onClose={() => setTripOpen(false)} />
        ) : (
          <RiderTrip ride={tripRide} onClose={() => setTripOpen(false)} />
        )
      ) : null}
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

/** During a trip: what's happening, in the place of the mode switch and search. */
function TripHeader({
  title,
  detail,
  onOpen,
}: {
  title: string;
  detail: string;
  onOpen: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}. Open the trip`}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.tripHeader,
        { backgroundColor: theme.primary, opacity: pressed ? 0.85 : 1 },
      ]}>
      <View style={{ flex: 1 }}>
        <ThemedText type="smallBold" style={{ color: theme.primaryText, fontSize: 17 }}>
          {title}
        </ThemedText>
        <ThemedText type="small" numberOfLines={1} style={{ color: theme.primaryText }}>
          {detail}
        </ThemedText>
      </View>
      <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
        Open ›
      </ThemedText>
    </Pressable>
  );
}

/**
 * The search, closed: one line saying what the map shows (tap to open the search page), and a
 * ⇄ button that flips To / From Unitec straight away, since riders switch direction often.
 */
function SearchPill({
  text,
  direction,
  onOpen,
  onFlip,
}: {
  text: string;
  direction: Direction;
  onOpen: () => void;
  onFlip: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.searchPill, { backgroundColor: theme.backgroundElement }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Search: ${text}. Change`}
        onPress={onOpen}
        style={({ pressed }) => [styles.searchPillMain, pressed && { opacity: 0.7 }]}>
        <ThemedText style={styles.filterIcon}>🔍</ThemedText>
        <ThemedText type="small" numberOfLines={1} style={{ flex: 1 }}>
          {text}
        </ThemedText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          direction === 'toCampus' ? `Switch to from ${CAMPUS.name}` : `Switch to to ${CAMPUS.name}`
        }
        onPress={onFlip}
        hitSlop={6}
        style={({ pressed }) => [
          styles.flip,
          { backgroundColor: theme.backgroundSelected, opacity: pressed ? 0.7 : 1 },
        ]}>
        <ThemedText type="smallBold">⇄</ThemedText>
      </Pressable>
    </View>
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
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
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
  needHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  tripTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  tripHeader: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderRadius: 18,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    height: 44,
    paddingLeft: Spacing.three,
    paddingRight: 6,
    borderRadius: 22,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
  searchPillMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    alignSelf: 'stretch',
  },
  flip: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topWidth: {
    width: '100%',
    maxWidth: MaxContentWidth,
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
  // Same height as the 🔔 so the bottom row lines up
  pill: {
    minHeight: BELL_SIZE,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    borderRadius: 999,
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
    maxWidth: '100%',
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
