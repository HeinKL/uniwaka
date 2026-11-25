import { useEffect, useState, type FormEvent } from 'react';

import { niceError, supabase } from '../supabase';

export function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    setBusy(false);
    if (err) setError(niceError(err.message));
  };

  return (
    <div className="center-page">
      <form className="auth card" onSubmit={submit}>
        <div>
          <h1>Uniwaka Admin</h1>
          <p className="muted">For the Uniwaka team only.</p>
        </div>
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error ? <p className="notice error">{error}</p> : null}
        <button className="primary" disabled={busy || !email || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

type Setup = { factorId: string; qr: string; secret: string };

/**
 * The second step: a 6-digit code from an authenticator app (Google Authenticator, 1Password,
 * Microsoft Authenticator…). The first time, it shows a QR code to add Uniwaka to the app.
 */
export function SecondStep({ onDone }: { onDone: () => void }) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error: err } = await supabase.auth.mfa.listFactors();
      if (err) return setError(niceError(err.message));
      const verified = data.totp.find((f) => f.status === 'verified');
      if (verified) return setFactorId(verified.id);
      // Start again cleanly if an earlier set-up wasn't finished
      for (const f of data.all.filter((f) => f.status !== 'verified')) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: enrolled, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Uniwaka admin',
      });
      if (enrollErr) return setError(niceError(enrollErr.message));
      setSetup({ factorId: enrolled.id, qr: enrolled.totp.qr_code, secret: enrolled.totp.secret });
      setFactorId(enrolled.id);
    })();
  }, []);

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: code.trim(),
    });
    setBusy(false);
    if (err) return setError(niceError(err.message));
    onDone();
  };

  return (
    <div className="center-page">
      <form className="auth card" onSubmit={verify}>
        <div>
          <h1>{setup ? 'Set up your second step' : 'Enter your code'}</h1>
          <p className="muted">
            {setup
              ? 'Admins confirm each sign-in with a code from an authenticator app, so a password alone can’t open the dashboard.'
              : 'Open your authenticator app and enter the 6-digit code for Uniwaka.'}
          </p>
        </div>
        {setup ? (
          <>
            <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
              <li>
                Install an authenticator app on your phone (Google Authenticator, Microsoft
                Authenticator or 1Password).
              </li>
              <li>In the app, add an account and scan this QR code.</li>
              <li>Type the 6-digit code it shows.</li>
            </ol>
            <img className="qr" src={setup.qr} alt="QR code to add Uniwaka to your authenticator app" />
            <details className="small">
              <summary>Can’t scan? Enter this key instead</summary>
              <code style={{ wordBreak: 'break-all' }}>{setup.secret}</code>
            </details>
          </>
        ) : null}
        <label>
          Code
          <input
            className="code-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            autoFocus
          />
        </label>
        {error ? <p className="notice error">{error}</p> : null}
        <button className="primary" disabled={busy || code.length !== 6 || !factorId}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </form>
    </div>
  );
}
