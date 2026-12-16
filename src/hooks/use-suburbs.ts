import { useEffect, useState } from 'react';

import type { Coord } from '@/data/types';
import { suburbOf } from '@/utils/place-search';

const keyOf = (c: Coord) => `${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}`;

/**
 * Until the suburb is known: the part of a name after its last comma ("…, Mount Albert"), or
 * nothing, so a street name never shows for a moment and then changes to the suburb.
 */
function guess(place: string) {
  if (!place.includes(',')) return '';
  return (place.split(',').pop()?.trim() ?? '').replace(/^Near /, '');
}

/**
 * Suburbs of map points (e.g. where rides start), looked up once each and cached. Returns a
 * function giving the suburb for a point, or a guess from its spot name while it loads.
 */
export function useSuburbs(points: Coord[]) {
  const [found, setFound] = useState<Record<string, string | null>>({});
  const keys = [...new Set(points.map(keyOf))].sort().join('|');
  useEffect(() => {
    let active = true;
    for (const point of points) {
      const key = keyOf(point);
      suburbOf(point).then((s) => {
        if (active) setFound((f) => (key in f && f[key] === s ? f : { ...f, [key]: s }));
      });
    }
    return () => {
      active = false;
    };
    // Only when the set of points changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);
  return (point: Coord, place: string) => found[keyOf(point)] || guess(place);
}
