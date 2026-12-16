import type { AppIconName } from '@/components/app-icon';
import type { Coord } from '@/data/types';

import { distanceKm } from './geo';

/*
 * Real road routes from OSRM (OpenStreetMap data), the free public demo server: no key, but
 * fair use only (about one request a second). Drive times have no live traffic; timing.ts adds a
 * rush-hour factor. For launch, move this behind a Supabase Edge Function using the Google Routes
 * API (traffic-aware); only this file should need to change.
 *
 * Results are cached for the session. Until a pair of points has a real answer, callers get the
 * straight-line estimate, and the pair is queued: lookups are batched into one OSRM `table`
 * request (all pairs between up to 60 points), then every `RouteTable` subscriber gets a new
 * snapshot so screens recompute.
 */

const OSRM = 'https://router.project-osrm.org';
/** Public server courtesy: at most one request per this many ms. */
const MIN_GAP_MS = 1100;
const MAX_POINTS = 60;
const RETRY_AFTER_MS = 60_000;

/** Straight-line fallback: km × 1.3 road factor at 30 km/h. */
const estimateMin = (a: Coord, b: Coord) => ((distanceKm(a, b) * 1.3) / 30) * 60;

const keyOf = (c: Coord) => `${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}`;
const pairKey = (a: string, b: string) => `${a}|${b}`;

const points = new Map<string, Coord>();
const minutes = new Map<string, number>();
const lines = new Map<string, Coord[]>();
const wantedPairs = new Set<string>();
const wantedLines = new Map<string, Coord[]>();
const listeners = new Set<() => void>();

let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastRequest = 0;
let pausedUntil = 0;

function notify() {
  version += 1;
  snapshot = makeTable(version);
  listeners.forEach((l) => l());
}

function schedule() {
  // Not during web server rendering: there's no one to show the results to
  if (timer || typeof window === 'undefined') return;
  const wait = Math.max(150, lastRequest + MIN_GAP_MS - Date.now(), pausedUntil - Date.now());
  timer = setTimeout(flush, wait);
}

async function flush() {
  timer = null;
  if (Date.now() < pausedUntil) return schedule();
  lastRequest = Date.now();
  try {
    if (wantedPairs.size) await fetchTable();
    else if (wantedLines.size) await fetchLine();
  } catch {
    // Server busy or offline: keep the estimates, try again later
    pausedUntil = Date.now() + RETRY_AFTER_MS;
  }
  if (wantedPairs.size || wantedLines.size) schedule();
}

async function fetchTable() {
  // Points involved in the wanted pairs, up to the batch limit
  const keys: string[] = [];
  for (const pk of wantedPairs) {
    for (const k of pk.split('|')) if (!keys.includes(k) && keys.length < MAX_POINTS) keys.push(k);
    if (keys.length >= MAX_POINTS) break;
  }
  const coords = keys.map((k) => points.get(k)!);
  const path = coords.map((c) => `${c.longitude},${c.latitude}`).join(';');
  const res = await fetch(`${OSRM}/table/v1/driving/${path}?annotations=duration`);
  if (!res.ok) throw new Error(`OSRM table ${res.status}`);
  const json = (await res.json()) as { code: string; durations?: (number | null)[][] };
  if (json.code !== 'Ok' || !json.durations) throw new Error(`OSRM table ${json.code}`);
  json.durations.forEach((row, i) =>
    row.forEach((sec, j) => {
      const pk = pairKey(keys[i], keys[j]);
      // No road between them (rare): fall back to the estimate for good
      minutes.set(pk, sec === null ? estimateMin(coords[i], coords[j]) : sec / 60);
      wantedPairs.delete(pk);
    }),
  );
  notify();
}

async function fetchLine() {
  const [lk, via] = wantedLines.entries().next().value as [string, Coord[]];
  wantedLines.delete(lk);
  const path = via.map((c) => `${c.longitude},${c.latitude}`).join(';');
  const res = await fetch(`${OSRM}/route/v1/driving/${path}?overview=full&geometries=geojson`);
  if (!res.ok) throw new Error(`OSRM route ${res.status}`);
  const json = (await res.json()) as {
    code: string;
    routes?: { geometry: { coordinates: [number, number][] } }[];
  };
  const coords = json.routes?.[0]?.geometry.coordinates;
  if (json.code !== 'Ok' || !coords) throw new Error(`OSRM route ${json.code}`);
  lines.set(
    lk,
    coords.map(([longitude, latitude]) => ({ latitude, longitude })),
  );
  notify();
}

/**
 * A snapshot of known drive times and road shapes. A new object arrives whenever more are
 * known, so pass it into calculations: memoised components then recompute with real times.
 */
export type RouteTable = {
  version: number;
  /** Driving minutes from a to b: real if known, otherwise the straight-line estimate. */
  min: (a: Coord, b: Coord) => number;
  /** The road path through these points, or the straight line between them until known. */
  line: (via: Coord[]) => Coord[];
};

function makeTable(v: number): RouteTable {
  return {
    version: v,
    min: (a, b) => {
      const ka = keyOf(a);
      const kb = keyOf(b);
      if (ka === kb) return 0;
      const known = minutes.get(pairKey(ka, kb));
      if (known !== undefined) return known;
      // Queue it (fetched in the background, outside rendering)
      points.set(ka, a);
      points.set(kb, b);
      wantedPairs.add(pairKey(ka, kb));
      schedule();
      return estimateMin(a, b);
    },
    line: (via) => {
      if (via.length < 2) return via;
      const lk = via.map(keyOf).join(';');
      const known = lines.get(lk);
      if (known) return known;
      if (!wantedLines.has(lk)) {
        wantedLines.set(lk, via);
        schedule();
      }
      return via;
    },
  };
}

let snapshot = makeTable(0);

export function subscribeRoutes(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getRoutes = () => snapshot;

export type DirectionStep = {
  /** "Turn left onto New North Road" */
  text: string;
  /** Icon for the turn, drawn by `AppIcon` */
  icon: AppIconName;
  /** Metres until the next step */
  metres: number;
};

export type Directions = {
  /** Driving minutes (no traffic; callers add the rush-hour factor if they want) */
  min: number;
  km: number;
  /** The road path, for the map */
  line: Coord[];
  steps: DirectionStep[];
};

type OsrmStep = {
  distance: number;
  name: string;
  maneuver: { type: string; modifier?: string; exit?: number };
};

const ARROWS: Record<string, AppIconName> = {
  left: 'turn-left',
  'slight left': 'turn-slight-left',
  'sharp left': 'turn-left',
  right: 'turn-right',
  'slight right': 'turn-slight-right',
  'sharp right': 'turn-right',
  straight: 'turn-straight',
  uturn: 'turn-around',
};

function stepText({ name, maneuver: m }: OsrmStep) {
  const road = name ? ` onto ${name}` : '';
  const dir = m.modifier && m.modifier !== 'straight' ? m.modifier : '';
  switch (m.type) {
    case 'depart':
      return name ? `Head off on ${name}` : 'Head off';
    case 'arrive':
      return 'Arrive';
    case 'turn':
    case 'end of road':
      return dir ? `Turn ${dir}${road}` : `Continue${road}`;
    case 'roundabout':
    case 'rotary':
    case 'exit roundabout':
    case 'roundabout turn':
      return m.exit
        ? `At the roundabout, take exit ${m.exit}${road}`
        : `At the roundabout, go${road}`;
    case 'fork':
      return dir ? `Keep ${dir}${road}` : `Keep going${road}`;
    case 'merge':
      return `Merge${road}`;
    case 'on ramp':
      return `Take the ramp${road}`;
    case 'off ramp':
      return `Take the exit${road}`;
    default:
      return `Continue${road}`;
  }
}

/**
 * Turn-by-turn directions from a moving car to its next stop, for the live trip view.
 * Not cached (the start keeps moving): the caller asks again only after moving a few hundred
 * metres or reaching a stop. Shares the public server's request spacing with the lookups above.
 */
export async function fetchDirections(from: Coord, to: Coord): Promise<Directions> {
  const wait = lastRequest + MIN_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();
  const path = `${from.longitude},${from.latitude};${to.longitude},${to.latitude}`;
  const res = await fetch(
    `${OSRM}/route/v1/driving/${path}?overview=full&geometries=geojson&steps=true`,
  );
  if (!res.ok) throw new Error(`OSRM route ${res.status}`);
  const json = (await res.json()) as {
    code: string;
    routes?: {
      duration: number;
      distance: number;
      geometry: { coordinates: [number, number][] };
      legs: { steps: OsrmStep[] }[];
    }[];
  };
  const r = json.routes?.[0];
  if (json.code !== 'Ok' || !r) throw new Error(`OSRM route ${json.code}`);
  return {
    min: r.duration / 60,
    km: r.distance / 1000,
    line: r.geometry.coordinates.map(([longitude, latitude]) => ({ latitude, longitude })),
    steps: r.legs
      .flatMap((l) => l.steps)
      .filter((s) => s.maneuver.type !== 'depart' || s.distance > 0)
      .map((s) => ({
        text: stepText(s),
        icon:
          s.maneuver.type === 'arrive'
            ? 'turn-arrive'
            : (ARROWS[s.maneuver.modifier ?? 'straight'] ?? 'turn-straight'),
        metres: s.distance,
      })),
  };
}
