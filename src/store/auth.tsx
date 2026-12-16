import type { Session } from '@supabase/supabase-js';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import type { Profile } from '@/data/types';
import { supabase, supabaseConfigured } from '@/lib/supabase';

type AuthResult = { error: string | null };

type AuthContextValue = {
  /** True until the stored session (and its profile) has been loaded. */
  loading: boolean;
  session: Session | null;
  email: string | null;
  profile: Profile | null;
  /** Emails a one-time sign-in code. Creates the account on first use (if the email is allowed). */
  sendCode: (email: string) => Promise<AuthResult>;
  /** Signs in with the emailed code; the auth listener then updates the session. */
  verifyCode: (email: string, code: string) => Promise<AuthResult>;
  /** Testing only (EXPO_PUBLIC_PASSWORD_SIGN_IN): password sign-in until the code email is set up. */
  signInWithPassword: (email: string, password: string) => Promise<AuthResult>;
  signUpWithPassword: (
    email: string,
    password: string,
  ) => Promise<AuthResult & { needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  saveProfile: (profile: Profile) => Promise<AuthResult>;
};

/** Supabase's sign-in errors in plain words. The signup hook's own message is already plain. */
function codeError(message: string) {
  if (/expired|invalid/i.test(message) && /token|otp/i.test(message))
    return 'That code is wrong or has expired. Check the latest email, or send a new code.';
  if (/rate limit|security purposes|after \d+ seconds/i.test(message))
    return 'Please wait a minute before asking for another code.';
  if (/banned/i.test(message))
    return 'This account has been suspended. If you think this is a mistake, contact the Uniwaka team.';
  if (/signups? not allowed/i.test(message)) return 'New sign-ups are closed right now.';
  return message;
}

const AuthContext = createContext<AuthContextValue | null>(null);

type ProfileRow = {
  name: string;
  neighborhood: string;
  route_from: string;
  route_to: string;
  route_from_lat: number | null;
  route_from_lng: number | null;
};

const fromRow = (r: ProfileRow): Profile => ({
  name: r.name,
  neighborhood: r.neighborhood,
  routeFrom: r.route_from,
  routeTo: r.route_to,
  spot:
    r.route_from_lat != null && r.route_from_lng != null
      ? { latitude: r.route_from_lat, longitude: r.route_from_lng }
      : null,
});

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('name, neighborhood, route_from, route_to, route_from_lat, route_from_lng')
    .eq('id', userId)
    .maybeSingle<ProfileRow>();
  if (error) console.warn('Failed to load profile:', error.message);
  return data ? fromRow(data) : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);

  useEffect(() => {
    if (!supabaseConfigured) return;
    let active = true;

    const apply = async (next: Session | null) => {
      const p = next ? await fetchProfile(next.user.id) : null;
      if (!active) return;
      setSession(next);
      setProfile(p);
      setLoading(false);
    };

    supabase.auth.getSession().then(({ data }) => apply(data.session));

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // Token refreshes don't change who is signed in; skip refetching the profile.
      if (event === 'TOKEN_REFRESHED') {
        setSession(next);
        return;
      }
      // Defer: Supabase recommends not awaiting other calls inside this callback.
      setTimeout(() => apply(next), 0);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const sendCode = async (email: string) => {
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: true },
    });
    return { error: error ? codeError(error.message) : null };
  };

  const verifyCode = async (email: string, code: string) => {
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: code.trim(),
      type: 'email',
    });
    return { error: error ? codeError(error.message) : null };
  };

  const signInWithPassword = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    return { error: error ? codeError(error.message) : null };
  };

  const signUpWithPassword = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
    });
    return { error: error?.message ?? null, needsConfirmation: !error && !data.session };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const saveProfile = async (p: Profile) => {
    if (!session) return { error: 'Not signed in' };
    const { error } = await supabase.from('profiles').upsert({
      id: session.user.id,
      name: p.name,
      neighborhood: p.neighborhood,
      route_from: p.routeFrom,
      route_to: p.routeTo,
      route_from_lat: p.spot?.latitude ?? null,
      route_from_lng: p.spot?.longitude ?? null,
    });
    if (!error) setProfile(p);
    return { error: error?.message ?? null };
  };

  return (
    <AuthContext
      value={{
        loading,
        session,
        email: session?.user.email ?? null,
        profile,
        sendCode,
        verifyCode,
        signInWithPassword,
        signUpWithPassword,
        signOut,
        saveProfile,
      }}>
      {children}
    </AuthContext>
  );
}

export function useAuth() {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
