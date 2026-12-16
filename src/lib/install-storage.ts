// Native: provide a persistent `localStorage` global (backed by SQLite) for the Supabase session.
import { requireOptionalNativeModule } from 'expo';

if (requireOptionalNativeModule('ExpoSQLite')) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('expo-sqlite/localStorage/install');
} else if (typeof globalThis.localStorage === 'undefined') {
  // Expo Go (SDK 58) doesn't ship the SQLite module: keep the session in memory, so the app
  // still runs there for testing (sign-in lasts until the app fully reloads). Builds use SQLite.
  const items = new Map<string, string>();
  const memory: Storage = {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (k) => {
      items.delete(k);
    },
    setItem: (k, v) => {
      items.set(k, String(v));
    },
  };
  globalThis.localStorage = memory;
}
