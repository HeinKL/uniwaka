import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.EXPO_PUBLIC_SUPABASE_URL as string | undefined;
const key = import.meta.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const configured = Boolean(url && key);

/**
 * The same publishable key as the app. Admin powers come from the database (public.admins plus
 * the second sign-in step), never from a secret key in the browser.
 */
export const supabase = createClient(url ?? 'https://placeholder.supabase.co', key ?? 'placeholder', {
  auth: { storageKey: 'uniwaka-admin-auth', persistSession: true, autoRefreshToken: true },
});

/** Error text from Supabase, in plain words where we know them. */
export function niceError(message: string) {
  if (/Admins only/i.test(message)) return 'Your admin sign-in has expired. Sign in again.';
  if (/Invalid login credentials/i.test(message)) return 'Wrong email or password.';
  if (/Invalid TOTP|invalid.*code/i.test(message)) return 'That code didn’t work. Try the newest one.';
  return message;
}
