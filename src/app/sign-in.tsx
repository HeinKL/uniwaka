import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Field, Ribbon, Segmented } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabaseConfigured } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Supabase codes are 6 digits by default; the dashboard can make them up to 10. */
const CODE_RE = /^\d{6,10}$/;

/**
 * Testing only: sign in with a password instead of an emailed code, until our own email sender
 * is set up (Supabase only sends codes through custom SMTP). Set in .env.local and in eas.json's
 * preview profile; leave it unset for launch builds.
 */
const PASSWORD_SIGN_IN = process.env.EXPO_PUBLIC_PASSWORD_SIGN_IN === 'true';

/**
 * One screen for signing in and joining. At launch: enter your email, then the code we email you.
 * Who may join is decided on the server (the signup hook in migration 0006), not here.
 */
export default function SignInScreen() {
  return (
    <Screen withTabBar={false} safeTop>
      {PASSWORD_SIGN_IN ? <PasswordSignIn /> : <CodeSignIn />}
    </Screen>
  );
}

function Hero({ title, text }: { title: string; text: string }) {
  const theme = useTheme();
  return (
    <>
      <View style={styles.hero}>
        <ThemedText style={[styles.brand, { color: theme.primary }]}>Uniwaka</ThemedText>
        <ThemedText style={styles.headline}>{title}</ThemedText>
        <ThemedText themeColor="textSecondary">{text}</ThemedText>
        <Ribbon
          from="Your street"
          fromIcon="pin"
          fromNote="neighbours nearby"
          to="Unitec"
          toIcon="campus"
          toNote="always free"
        />
      </View>
      {!supabaseConfigured && (
        <Card style={{ borderWidth: 1, borderColor: theme.danger }}>
          <ThemedText type="smallBold" style={{ color: theme.danger }}>
            Supabase isn’t configured
          </ThemedText>
          <ThemedText type="small">
            Copy .env.example to .env.local, add your project URL and publishable key, then restart
            the dev server.
          </ThemedText>
        </Card>
      )}
    </>
  );
}

function Messages({ error, info }: { error: string | null; info: string | null }) {
  const theme = useTheme();
  return (
    <>
      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : null}
      {info ? (
        <Card style={{ backgroundColor: theme.primarySoft }}>
          <ThemedText type="small">{info}</ThemedText>
        </Card>
      ) : null}
    </>
  );
}

function CodeSignIn() {
  const theme = useTheme();
  const { sendCode, verifyCode } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const trimmed = email.trim().toLowerCase();
  const canSend = supabaseConfigured && EMAIL_RE.test(trimmed) && !busy;
  const canVerify = CODE_RE.test(code.trim()) && !busy;

  const send = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: e } = await sendCode(trimmed);
    setBusy(false);
    if (e) return setError(e);
    setCode('');
    setStep('code');
    setInfo(`We sent a code to ${trimmed}. It can take a minute; check your junk folder too.`);
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await verifyCode(trimmed, code);
    // On success the auth listener updates the session and the router guard moves on
    setBusy(false);
    if (e) setError(e);
  };

  const changeEmail = () => {
    setStep('email');
    setCode('');
    setError(null);
    setInfo(null);
  };

  return (
    <>
      <Hero
        title={step === 'email' ? 'Kia ora, neighbour.' : 'Check your email.'}
        text={
          step === 'email'
            ? 'Free, non-profit carpooling to and from Unitec. Sign in or join with your Unitec email.'
            : 'Enter the code we sent you to sign in.'
        }
      />

      {step === 'email' ? (
        <Field
          label="Unitec email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@unitec.ac.nz"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="send"
          onSubmitEditing={canSend ? send : undefined}
        />
      ) : (
        <Field
          label="Code"
          value={code}
          onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
          placeholder="6-digit code"
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={10}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={canVerify ? verify : undefined}
        />
      )}

      <Messages error={error} info={info} />

      {step === 'email' ? (
        <Button label={busy ? 'Sending…' : 'Send code'} onPress={send} disabled={!canSend} />
      ) : (
        <>
          <Button label={busy ? 'Checking…' : 'Sign in'} onPress={verify} disabled={!canVerify} />
          <View style={styles.links}>
            <Pressable
              onPress={send}
              disabled={busy}
              hitSlop={8}
              accessibilityRole="button"
              style={styles.link}>
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                Send a new code
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={changeEmail}
              hitSlop={8}
              accessibilityRole="button"
              style={styles.link}>
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                Use a different email
              </ThemedText>
            </Pressable>
          </View>
        </>
      )}
    </>
  );
}

function PasswordSignIn() {
  const { signInWithPassword, signUpWithPassword } = useAuth();
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const canSubmit =
    supabaseConfigured && EMAIL_RE.test(email.trim()) && password.length >= 6 && !busy;

  const submit = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    if (mode === 'signIn') {
      const { error: e } = await signInWithPassword(email, password);
      if (e) setError(e);
    } else {
      const { error: e, needsConfirmation } = await signUpWithPassword(email, password);
      if (e) setError(e);
      else if (needsConfirmation) {
        setInfo(`We sent a confirmation link to ${email.trim()}. Open it, then sign in here.`);
        setMode('signIn');
        setPassword('');
      }
    }
    // On success the auth listener updates the session and the router guard moves on
    setBusy(false);
  };

  return (
    <>
      <Hero
        title="Kia ora, neighbour."
        text="Share the drive to Unitec with people who live near you. Test version: sign in with a password (at launch, a code sent to your Unitec email)."
      />
      <Segmented
        options={[
          { value: 'signIn', label: 'Sign in' },
          { value: 'signUp', label: 'Create account' },
        ]}
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
          setInfo(null);
        }}
      />
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="you@unitec.ac.nz"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        placeholder={mode === 'signUp' ? 'At least 6 characters' : 'Your password'}
        secureTextEntry
        autoCapitalize="none"
        autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
        textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
        onSubmitEditing={canSubmit ? submit : undefined}
      />
      <Messages error={error} info={info} />
      <Button
        label={busy ? 'Please wait…' : mode === 'signIn' ? 'Sign in' : 'Create account'}
        onPress={submit}
        disabled={!canSubmit}
      />
    </>
  );
}

const styles = StyleSheet.create({
  hero: {
    gap: Spacing.two,
    paddingVertical: Spacing.four,
  },
  brand: {
    fontSize: 16,
    fontWeight: 800,
    letterSpacing: 0.5,
  },
  headline: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: 800,
    letterSpacing: -0.4,
  },
  links: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  link: {
    paddingVertical: Spacing.two,
  },
});
