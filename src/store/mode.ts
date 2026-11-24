import '@/lib/install-storage';

import { useSyncExternalStore } from 'react';

/** The app-wide mode: what someone is doing today. Home, Trips and the offer form follow it. */
export type Mode = 'riding' | 'driving';

const KEY = 'uniwaka.mode';
const listeners = new Set<() => void>();
let current: Mode | null = null;

function read(): Mode {
  if (current) return current;
  try {
    const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    current = saved === 'driving' ? 'driving' : 'riding';
  } catch {
    current = 'riding';
  }
  return current;
}

export function setMode(mode: Mode) {
  current = mode;
  try {
    localStorage?.setItem(KEY, mode);
  } catch {
    // Not saved (e.g. private browsing): it still applies for this session
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The current mode and a setter. Remembered on the device, so a regular driver opens the app in
 * Driver mode. Server rendering (web) always starts as 'riding', and the saved mode takes over
 * once the page has loaded.
 */
export function useMode(): [Mode, (mode: Mode) => void] {
  const mode = useSyncExternalStore(subscribe, read, () => 'riding' as const);
  return [mode, setMode];
}
