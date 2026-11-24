import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Button, Chip, Field, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { CAMPUS } from '@/data/campus';
import { NEIGHBORHOODS, POPULAR_PLACES } from '@/data/places';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/store/auth';

export default function OnboardingScreen() {
  const theme = useTheme();
  const { saveProfile, signOut, email } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [neighborhood, setNeighborhood] = useState('Grey Lynn');
  const [routeFrom, setRouteFrom] = useState('');

  const ready = Boolean(name.trim() && routeFrom.trim()) && !saving;

  const finish = async () => {
    setSaving(true);
    setError(null);
    const { error: e } = await saveProfile({
      name: name.trim(),
      neighborhood,
      routeFrom: routeFrom.trim(),
      routeTo: CAMPUS.name,
    });
    // On success the router guard moves to the app; only handle failure here.
    if (e) {
      setError(e);
      setSaving(false);
    }
  };

  const fillDemo = () => {
    setName((n) => n || 'Hein');
    setNeighborhood('Grey Lynn');
    setRouteFrom('Grey Lynn shops');
  };

  return (
    <Screen withTabBar={false} safeTop>
      <View style={styles.hero}>
        <ThemedText style={[styles.brand, { color: theme.primary }]}>Uniwaka</ThemedText>
        <ThemedText style={styles.headline}>Free rides to and from Unitec.</ThemedText>
        <ThemedText themeColor="textSecondary">
          Non-profit and volunteer-run. Share a ride with students and staff heading the same way.
          Tell us where you usually travel from and we’ll highlight rides from there.
        </ThemedText>
      </View>

      <Field label="Your first name" value={name} onChangeText={setName} placeholder="e.g. Aroha" />

      <SectionLabel>Your neighbourhood</SectionLabel>
      <View style={styles.row}>
        {NEIGHBORHOODS.map((n) => (
          <Chip
            key={n}
            label={n}
            selected={neighborhood === n}
            onPress={() => setNeighborhood(n)}
          />
        ))}
      </View>

      <SectionLabel>{`Your usual trip to ${CAMPUS.name}`}</SectionLabel>
      <Field
        label="Usual pickup spot"
        value={routeFrom}
        onChangeText={setRouteFrom}
        placeholder="e.g. Grey Lynn shops"
      />
      <Suggestions onPick={setRouteFrom} current={routeFrom} />
      <ThemedText type="small" themeColor="textSecondary">
        {routeFrom.trim() || 'Your spot'} ⇄ {CAMPUS.fullName}
      </ThemedText>

      <View style={styles.actions}>
        {error ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            Couldn’t save your profile: {error}
          </ThemedText>
        ) : null}
        <Button label={saving ? 'Saving…' : 'Show my rides'} onPress={finish} disabled={!ready} />
        <Button variant="secondary" label="Use an example spot" onPress={fillDemo} />
        <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
          Signed in as {email} ·{' '}
          <ThemedText type="smallBold" themeColor="primary" onPress={signOut}>
            Sign out
          </ThemedText>
        </ThemedText>
      </View>
    </Screen>
  );
}

function Suggestions({ current, onPick }: { current: string; onPick: (v: string) => void }) {
  return (
    <View style={styles.row}>
      {POPULAR_PLACES.map((p) => (
        <Chip key={p} label={p} selected={current === p} onPress={() => onPick(p)} />
      ))}
    </View>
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
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  actions: {
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
  center: {
    textAlign: 'center',
  },
});
