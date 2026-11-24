import './install-storage';

import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

/** False until `.env.local` has the Supabase URL and publishable key. */
export const supabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

/**
 * Supabase client. Sessions are persisted in localStorage (expo-sqlite on native, the browser on web),
 * so users stay signed in across app launches.
 * Uses placeholder values when not configured so the app can show setup instructions instead of crashing.
 */
export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabasePublishableKey || 'placeholder',
  {
    auth: {
      // Undefined during web server rendering; Supabase then keeps the session in memory.
      storage: typeof localStorage === 'undefined' ? undefined : localStorage,
      autoRefreshToken: supabaseConfigured,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);

// Only refresh tokens while the app is in the foreground.
if (Platform.OS !== 'web' && supabaseConfigured) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
