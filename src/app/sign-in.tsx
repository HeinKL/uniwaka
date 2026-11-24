import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabaseConfigured } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

type Mode = 'signIn' | 'signUp';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignInScreen() {
  const theme = useTheme();
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const validEmail = EMAIL_RE.test(email.trim());
  const validPassword = password.length >= 6;
  const canSubmit = supabaseConfigured && validEmail && validPassword && !busy;

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    if (mode === 'signIn') {
      const { error: e } = await signIn(email, password);
      if (e) setError(e);
    } else {
      const { error: e, needsConfirmation } = await signUp(email, password);
      if (e) setError(e);
      else if (needsConfirmation) {
        setInfo(`We sent a confirmation link to ${email.trim()}. Open it, then sign in here.`);
        setMode('signIn');
        setPassword('');
      }
    }
    // On success, the auth listener updates the session and the router guard moves on.
    setBusy(false);
  };

  return (
    <Screen withTabBar={false} safeTop>
      <View style={styles.hero}>
        <ThemedText style={[styles.brand, { color: theme.primary }]}>Uniwaka</ThemedText>
        <ThemedText style={styles.headline}>
          {mode === 'signIn' ? 'Welcome back, neighbour.' : 'Join the Unitec ride circle.'}
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          Free, non-profit carpooling to and from Unitec.
        </ThemedText>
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

      <View style={styles.modes}>
        <Chip label="Sign in" selected={mode === 'signIn'} onPress={() => switchMode('signIn')} />
        <Chip
          label="Create account"
          selected={mode === 'signUp'}
          onPress={() => switchMode('signUp')}
        />
      </View>

      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="you@example.com"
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

      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}
      {info ? (
        <Card style={{ backgroundColor: theme.primarySoft }}>
          <ThemedText type="small">{info}</ThemedText>
        </Card>
      ) : null}

      <Button
        label={busy ? 'Please wait…' : mode === 'signIn' ? 'Sign in' : 'Create account'}
        onPress={submit}
        disabled={!canSubmit}
      />
    </Screen>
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
    fontSize: 30,
    lineHeight: 36,
    fontWeight: 700,
  },
  modes: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
});
