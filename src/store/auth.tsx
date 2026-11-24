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
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string) => Promise<AuthResult & { needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  saveProfile: (profile: Profile) => Promise<AuthResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

type ProfileRow = {
  name: string;
  neighborhood: string;
  route_from: string;
  route_to: string;
};

const fromRow = (r: ProfileRow): Profile => ({
  name: r.name,
  neighborhood: r.neighborhood,
  routeFrom: r.route_from,
  routeTo: r.route_to,
});

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('name, neighborhood, route_from, route_to')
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

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return { error: error?.message ?? null };
  };

  const signUp = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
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
        signIn,
        signUp,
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
