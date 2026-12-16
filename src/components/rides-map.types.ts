import type { AppIconName } from '@/components/app-icon';
import type { Coord } from '@/data/types';

export type MapPin = {
  id: string;
  /**
   * driver = a posted ride · rider = someone asking for a lift ·
   * campus = the destination · me = the viewer's own spot
   */
  kind: 'driver' | 'rider' | 'campus' | 'me';
  coordinate: Coord;
  /** The signed-in user's own ride or request */
  mine: boolean;
  title: string;
  /** Lets the user drag this pin to a new spot (reported via `onPinDrag`). */
  draggable?: boolean;
  /**
   * Rider view: where this driver's ride stands for me (see `riderStatus()` in the store).
   * Colours match the ride cards: white + blue ring (available), light blue + ring (requested),
   * solid blue (accepted), faded grey (closed / full).
   */
  status?: 'available' | 'requested' | 'accepted' | 'closed' | 'full' | 'completed' | 'cancelled';
  /** Several rides start at this same spot: shown as a number on the pin */
  count?: number;
};

export type MapPadding = { top: number; bottom: number; left: number; right: number };

export type RidesMapProps = {
  pins: MapPin[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Driver route to draw: the road path (or a straight line until it's known), if any. */
  route?: Coord[];
  /** Points the camera should keep in view. */
  fitTo: Coord[];
  /** A draggable pin was dropped somewhere new. */
  onPinDrag?: (id: string, coord: Coord) => void;
  /** The map itself (not a pin) was tapped. */
  onMapPress?: (coord: Coord) => void;
  /** Space to keep clear when framing `fitTo`. Defaults to Home's overlay cards. */
  padding?: MapPadding;
  /**
   * Where the map's credit sits, clear of the screen's own cards. Phones show the Google / Apple
   * logo at the bottom left themselves (adding mapPadding would skew fitting the pins), so this
   * is currently unused there; web's Leaflet shows its own credit.
   */
  attribution?: { top?: number; bottom?: number };
};

/** OpenStreetMap tiles for the web map (fair use only: swap for a tile provider at launch). Phones use their built-in map. */
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

/** Fill and ring colours for a pin (theme colours passed in). */
type PinTheme = {
  primary: string;
  rider: string;
  requested: string;
  accepted: string;
  inactive: string;
  campus: string;
  me: string;
  text: string;
};

/**
 * Fill, ring and opacity for a pin. Driver pins in Rider view take their trip status colour
 * (the same as the ride cards): deep blue available, yellow requested, teal accepted, grey otherwise.
 */
export function pinColors(pin: MapPin, theme: PinTheme) {
  switch (pin.status) {
    case 'available':
      return { fill: theme.rider, ring: '#fff', ringWidth: 2, opacity: 1 };
    case 'requested':
      return { fill: theme.requested, ring: '#fff', ringWidth: 2, opacity: 1 };
    case 'accepted':
      return { fill: theme.accepted, ring: '#fff', ringWidth: 2, opacity: 1 };
    case 'closed':
    case 'full':
    case 'completed':
    case 'cancelled':
      return { fill: theme.inactive, ring: '#fff', ringWidth: 2, opacity: 0.8 };
    default:
      return {
        fill: theme[pin.kind === 'driver' ? 'primary' : pin.kind],
        ring: pin.mine ? theme.text : '#fff',
        ringWidth: 2,
        opacity: 1,
      };
  }
}

/** Ring for the selected pin, so it stands out from pins of the same status. */
export const SELECTED_RING = { color: '#0A2540', width: 4 };

/** The Lucide icon drawn on each kind of pin (white, on the pin's colour). */
export const PIN_ICON = {
  driver: 'car',
  rider: 'rider',
  campus: 'campus',
  me: 'pin',
} as const satisfies Record<string, AppIconName>;

/** Space covered by the overlay cards, so fitted content isn't hidden behind them. */
export const MAP_PADDING: MapPadding = { top: 230, bottom: 300, left: 40, right: 40 };

/** Stable key for the camera framing: re-fit when the points or the padding change. */
export const frameKey = (cs: Coord[], p: MapPadding) =>
  `${coordsKey(cs)}#${p.top},${p.bottom},${p.left},${p.right}`;

/** Stable key for a list of coordinates, so effects only re-run when they really change. */
export const coordsKey = (cs: Coord[]) =>
  cs.map((c) => `${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}`).join('|');
