import { useSyncExternalStore } from 'react';

/** Tiny hash router: #/users, #/users/<id>, #/reports, #/audit. */
const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
export function useRoute(): string[] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return parts.length ? parts : ['users'];
}
export const go = (path: string) => {
  window.location.hash = `#/${path}`;
};
