import 'leaflet/dist/leaflet.css';

import type * as L from 'leaflet';
import { useEffect, useRef, useState } from 'react';

import { PIN_SVG } from '@/components/pin-svg';
import { useTheme } from '@/hooks/use-theme';

import {
  frameKey,
  MAP_PADDING,
  pinColors,
  SELECTED_RING,
  TILE_URL,
  type RidesMapProps,
} from './rides-map.types';

type Leaflet = typeof L;

/**
 * Web map: Leaflet with OpenStreetMap tiles (free, no API key).
 * Leaflet touches `window` on import, so it is loaded lazily on the client only.
 * The public OSM tile server is fine for development; use a tile provider for production traffic.
 */
/** A white Lucide icon for a pin, as SVG markup (the web map draws pins as HTML). */
function pinSvg(kind: string, size: number) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${PIN_SVG[kind] ?? ''}</svg>`;
}

export function RidesMap({
  pins,
  selectedId,
  onSelect,
  route,
  fitTo,
  onPinDrag,
  onMapPress,
  padding = MAP_PADDING,
}: RidesMapProps) {
  const theme = useTheme();
  const el = useRef<HTMLDivElement>(null);
  const lib = useRef<Leaflet | null>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [ready, setReady] = useState(false);
  const handlers = useRef({ onSelect, onPinDrag, onMapPress });
  const fitRef = useRef(fitTo);
  const paddingRef = useRef(padding);
  const fitKey = frameKey(fitTo, padding);

  // Keep the latest values without re-creating the map
  useEffect(() => {
    handlers.current = { onSelect, onPinDrag, onMapPress };
    fitRef.current = fitTo;
    paddingRef.current = padding;
  });

  // Create the map once (client only)
  useEffect(() => {
    let cancelled = false;
    let remeasure: ReturnType<typeof setTimeout> | undefined;
    import('leaflet').then((mod) => {
      const Lf = (mod as unknown as { default?: Leaflet }).default ?? (mod as Leaflet);
      if (cancelled || !el.current || map.current) return;
      lib.current = Lf;
      const m = Lf.map(el.current, { zoomControl: false });
      Lf.tileLayer(TILE_URL, {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(m);
      Lf.control.zoom({ position: 'topright' }).addTo(m);
      m.on('click', (e: L.LeafletMouseEvent) => {
        handlers.current.onSelect(null);
        handlers.current.onMapPress?.({ latitude: e.latlng.lat, longitude: e.latlng.lng });
      });
      layer.current = Lf.layerGroup().addTo(m);
      map.current = m;
      // The container may still be animating in (e.g. inside a modal), so re-measure once laid out
      remeasure = setTimeout(() => {
        if (map.current === m) m.invalidateSize();
      }, 300);
      setReady(true);
    });
    return () => {
      cancelled = true;
      // A map closed quickly (e.g. the spot picker) must not be touched afterwards, or Leaflet
      // throws "Cannot read properties of undefined (reading '_leaflet_pos')"
      clearTimeout(remeasure);
      const m = map.current;
      map.current = null;
      layer.current = null;
      if (m) {
        m.stop();
        m.off();
        // Leaflet finishes a zoom animation with a 250 ms timer that it runs even after remove(),
        // which crashes ("_leaflet_pos") if the map closes mid-zoom, e.g. the spot picker closing
        // straight after a pick. So when a zoom is running, remove the map once it has finished.
        const zooming = (m as unknown as { _animatingZoom?: boolean })._animatingZoom;
        if (zooming) setTimeout(() => m.remove(), 300);
        else m.remove();
      }
    };
  }, []);

  // Re-frame only when the set of points to fit actually changes
  useEffect(() => {
    const Lf = lib.current;
    const m = map.current;
    const pts = fitRef.current;
    const pad = paddingRef.current;
    if (!ready || !Lf || !m || pts.length === 0) return;
    const bounds = Lf.latLngBounds(pts.map((c) => [c.latitude, c.longitude] as [number, number]));
    m.fitBounds(bounds, {
      paddingTopLeft: [pad.left, pad.top],
      paddingBottomRight: [pad.right, pad.bottom],
      maxZoom: 15,
      animate: true,
    });
  }, [ready, fitKey]);

  // Redraw the route and the pins
  useEffect(() => {
    const Lf = lib.current;
    const g = layer.current;
    if (!ready || !Lf || !g) return;

    g.clearLayers();
    if (route) {
      Lf.polyline(
        route.map((c) => [c.latitude, c.longitude] as [number, number]),
        { color: theme.primary, weight: 4, dashArray: '8 6', interactive: false },
      ).addTo(g);
    }

    for (const pin of pins) {
      const selected = pin.id === selectedId;
      const size = selected ? 44 : 36;
      const base = pinColors(pin, theme);
      const color = base.fill;
      const ring = selected ? SELECTED_RING.color : base.ring;
      const ringWidth = selected ? SELECTED_RING.width : base.ringWidth;
      const opacity = selected ? 1 : base.opacity;
      const icon = Lf.divIcon({
        className: '',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};opacity:${opacity};border:${ringWidth}px solid ${ring};display:flex;align-items:center;justify-content:center;font-size:${selected ? 22 : 18}px;box-shadow:${selected ? '0 0 0 4px rgba(255,255,255,.85),0 4px 12px rgba(0,0,0,.45)' : '0 2px 6px rgba(0,0,0,.3)'};cursor:${pin.draggable ? 'grab' : 'pointer'};position:relative">${pinSvg(pin.kind, selected ? 24 : 20)}${
          pin.count && pin.count > 1
            ? `<span style="position:absolute;top:-8px;right:-8px;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:10px;background:${theme.text};color:${theme.background};border:2px solid #fff;font:700 11px/16px system-ui,sans-serif;text-align:center">${pin.count}</span>`
            : ''
        }</div>`,
      });
      Lf.marker([pin.coordinate.latitude, pin.coordinate.longitude], {
        icon,
        title: pin.title,
        zIndexOffset: selected ? 1000 : 0,
        draggable: pin.draggable,
      })
        // Marker clicks don't bubble to the map, so this won't also deselect
        .on('click', () => handlers.current.onSelect(pin.id))
        .on('dragend', (e: L.DragEndEvent) => {
          const { lat, lng } = (e.target as L.Marker).getLatLng();
          handlers.current.onPinDrag?.(pin.id, { latitude: lat, longitude: lng });
        })
        .addTo(g);
    }
  }, [ready, pins, selectedId, route, theme]);

  return <div ref={el} style={{ position: 'absolute', inset: 0, zIndex: 0 }} />;
}
