import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';

import { AuditPage } from './pages/Audit';
import { ReportsPage } from './pages/Reports';
import { SecondStep, SignIn } from './pages/SignIn';
import { UserPage } from './pages/UserDetail';
import { UsersPage } from './pages/Users';
import { useRoute } from './router';
import { configured, supabase } from './supabase';

type Gate = 'loading' | 'signed-out' | 'not-admin' | 'second-step' | 'ok';

/**
 * Who gets in: signed in → listed in public.admins → second step (authenticator app) done.
 * The database checks the same things on every request, so this is only the friendly front door.
 */
export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [gate, setGate] = useState<Gate>('loading');

  const check = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) return setGate('signed-out');
    const { data: isAdmin, error } = await supabase.rpc('am_i_admin');
    if (error || !isAdmin) return setGate('not-admin');
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setGate(aal?.currentLevel === 'aal2' ? 'ok' : 'second-step');
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => check(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      // Re-check on sign-in/out and after the second step; token refreshes keep the same gate
      if (event !== 'TOKEN_REFRESHED') setTimeout(() => check(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [check]);

  if (!configured) {
    return (
      <div className="center-page">
        <div className="auth card">
          <h1>Uniwaka Admin</h1>
          <p className="notice error">
            Supabase isn’t configured. Add EXPO_PUBLIC_SUPABASE_URL and
            EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to the app’s .env.local, then restart.
          </p>
        </div>
      </div>
    );
  }
  if (gate === 'loading') return <div className="center-page muted">Loading…</div>;
  if (gate === 'signed-out') return <SignIn />;
  if (gate === 'second-step') return <SecondStep onDone={() => check(session)} />;
  if (gate === 'not-admin') {
    return (
      <div className="center-page">
        <div className="auth card">
          <h1>No admin access</h1>
          <p className="muted">
            {session?.user.email} isn’t an admin. Ask the project lead to add you, then sign in
            again.
          </p>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    );
  }
  return <Dashboard email={session?.user.email ?? ''} />;
}

function Dashboard({ email }: { email: string }) {
  const route = useRoute();
  const [openReports, setOpenReports] = useState(0);

  // The count beside "Complaints" refreshes whenever the page changes
  const page = route.join('/');
  useEffect(() => {
    supabase
      .rpc('admin_list_reports', { p_status: 'active', p_limit: 500 })
      .then(({ data }) => setOpenReports(data?.length ?? 0));
  }, [page]);

  const nav = [
    { path: 'users', label: 'Users' },
    { path: 'reports', label: 'Complaints', count: openReports },
    { path: 'audit', label: 'Activity log' },
  ];

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          Uniwaka <span>Admin</span>
        </div>
        {nav.map((n) => (
          <a key={n.path} href={`#/${n.path}`} className={`nav ${route[0] === n.path ? 'on' : ''}`}>
            {n.label}
            {n.count ? <span className="count">{n.count}</span> : null}
          </a>
        ))}
        <div className="side-foot">
          <span className="small muted">{email}</span>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </aside>
      <main className="main">
        {route[0] === 'users' && route[1] ? (
          <UserPage id={route[1]} />
        ) : route[0] === 'reports' ? (
          <ReportsPage />
        ) : route[0] === 'audit' ? (
          <AuditPage />
        ) : (
          <UsersPage />
        )}
      </main>
    </div>
  );
}
