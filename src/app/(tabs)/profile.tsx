import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { SpotPicker, SpotPreview, spotCoord, type SpotValue } from '@/components/spot-picker';
import { ThemedText } from '@/components/themed-text';
import {
  Avatar,
  Button,
  Card,
  Chip,
  Field,
  Icon,
  IconCircle,
  ProgressBar,
  Row,
  SectionLabel,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { CAMPUS } from '@/data/campus';
import { COMMUNITY_GOAL, NEIGHBORHOODS } from '@/data/places';
import type { Profile } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/store/auth';
import { useRides } from '@/store/rides';

const GUIDELINES = [
  {
    icon: { ios: 'heart.fill', android: 'favorite', web: 'favorite' },
    title: 'Always free',
    body: 'Uniwaka is non-profit. No fares, no commissions, no ads.',
  },
  {
    icon: { ios: 'clock.fill', android: 'schedule', web: 'schedule' },
    title: 'Be on time',
    body: 'Arrive a few minutes early, and cancel as soon as plans change.',
  },
  {
    icon: { ios: 'hand.raised.fill', android: 'front_hand', web: 'front_hand' },
    title: 'Respect & safety',
    body: 'Be kind. Share your trip details with someone you trust.',
  },
] as const;

export default function ProfileScreen() {
  const theme = useTheme();
  const { profile, stats } = useRides();
  const { email, signOut } = useAuth();
  const [editing, setEditing] = useState(false);
  if (!profile) return null;

  const communityDone = COMMUNITY_GOAL.done + stats.tripsShared;

  return (
    <Screen modeSwitch title="Profile">
      {editing ? (
        <EditProfile profile={profile} email={email} onDone={() => setEditing(false)} />
      ) : (
        <View style={styles.profile}>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.name}>{profile.name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {profile.neighborhood} neighbour · usual spot {profile.routeFrom}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {email}
            </ThemedText>
          </View>
          <Avatar name={profile.name} size={60} />
        </View>
      )}

      <SectionLabel>Your impact</SectionLabel>
      <View style={styles.stats}>
        <Stat value={stats.tripsShared} label="Trips shared" />
        <Stat value={stats.kmShared} label="Km shared" />
        <Stat value={stats.co2SavedKg} label="kg CO₂ saved" />
      </View>

      <SectionLabel>{`${CAMPUS.name} this month`}</SectionLabel>
      <Card style={{ backgroundColor: theme.primarySoft }}>
        <View style={styles.goalHeader}>
          <ThemedText type="smallBold">Community goal</ThemedText>
          <ThemedText type="smallBold" themeColor="primary">
            {communityDone} / {COMMUNITY_GOAL.target} rides
          </ThemedText>
        </View>
        <ProgressBar value={communityDone} max={COMMUNITY_GOAL.target} />
        <ThemedText type="small">
          {COMMUNITY_GOAL.target - communityDone} more shared rides to and from {CAMPUS.name} and we
          hit this month’s goal 🌱 Every trip you share counts.
        </ThemedText>
      </Card>

      <SectionLabel>Community guidelines</SectionLabel>
      <View>
        {GUIDELINES.map((g, i) => (
          <Row
            key={g.title}
            first={i === 0}
            left={
              <View style={[styles.guideIcon, { backgroundColor: theme.primarySoft }]}>
                <Icon name={g.icon} color="primary" />
              </View>
            }
            title={g.title}
            subtitle={g.body}
          />
        ))}
      </View>

      <SectionLabel>Account</SectionLabel>
      {editing ? null : (
        <Row
          first
          left={<IconCircle icon="✏️" />}
          title="Edit profile"
          subtitle="Name, neighbourhood and usual spot"
          right={<ThemedText themeColor="textSecondary">›</ThemedText>}
          onPress={() => setEditing(true)}
        />
      )}
      <ThemedText type="small" themeColor="textSecondary">
        Your profile, trips and seat requests are saved securely in the Uniwaka database. Other
        members see your name and the spots you choose. Only a driver who accepts you gets your
        pickup’s street address, and your live position is shared only while you drive a trip, with
        the riders on it.
      </ThemedText>
      <Button variant="danger" label="Sign out" onPress={signOut} />
    </Screen>
  );
}

/**
 * Edit name, neighbourhood and usual pickup spot, in place on the Profile page (no extra screen).
 * Email is the sign-in, so it isn't editable here.
 */
function EditProfile({
  profile,
  email,
  onDone,
}: {
  profile: Profile;
  email: string | null;
  onDone: () => void;
}) {
  const theme = useTheme();
  const { saveProfile } = useAuth();
  const [name, setName] = useState(profile.name);
  const [neighborhood, setNeighborhood] = useState(profile.neighborhood);
  const { location } = useRides();
  const [spot, setSpot] = useState<SpotValue>({ place: profile.routeFrom, pinned: profile.spot });
  const [picking, setPicking] = useState(false);
  const routeFrom = spot.place;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changed =
    name.trim() !== profile.name ||
    neighborhood !== profile.neighborhood ||
    routeFrom.trim() !== profile.routeFrom ||
    spot.pinned !== profile.spot;
  const valid = name.trim().length > 0 && name.trim().length <= 60 && routeFrom.trim().length > 1;

  const save = async () => {
    setSaving(true);
    setError(null);
    const { error: e } = await saveProfile({
      ...profile,
      name: name.trim(),
      neighborhood,
      routeFrom: routeFrom.trim(),
      spot: spotCoord(spot, location.center),
    });
    setSaving(false);
    if (e) setError(e);
    else onDone();
  };

  // Show the profile's own neighbourhood as a choice even if it isn't in the list
  const neighbourhoods = NEIGHBORHOODS.includes(profile.neighborhood)
    ? NEIGHBORHOODS
    : [profile.neighborhood, ...NEIGHBORHOODS];

  return (
    <Card style={styles.edit}>
      <ThemedText type="smallBold" style={{ fontSize: 18 }}>
        Edit profile
      </ThemedText>
      <Field label="First name" value={name} onChangeText={setName} placeholder="e.g. Aroha" />

      <ThemedText type="smallBold">Neighbourhood</ThemedText>
      <View style={styles.row}>
        {neighbourhoods.map((n) => (
          <Chip
            key={n}
            label={n}
            selected={neighborhood === n}
            onPress={() => setNeighborhood(n)}
          />
        ))}
      </View>

      <ThemedText type="smallBold">Usual pickup spot</ThemedText>
      <SpotPreview
        value={spot}
        fallback={location.center}
        onPress={() => setPicking(true)}
        hint="Your default start"
      />
      {picking ? (
        <SpotPicker
          value={spot}
          onDone={(v) => {
            setSpot(v);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
          label="Usual pickup spot"
          direction="toCampus"
          showRoute={false}
          usual={null}
          fallback={location.center}
        />
      ) : null}

      <ThemedText type="small" themeColor="textSecondary">
        Email: {email} (your sign-in, can’t be changed here)
      </ThemedText>

      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          Couldn’t save your profile: {error}
        </ThemedText>
      ) : null}
      <Button
        label={saving ? 'Saving…' : 'Save'}
        onPress={save}
        disabled={!changed || !valid || saving}
      />
      <Button variant="secondary" label="Cancel" onPress={onDone} />
    </Card>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  const theme = useTheme();
  return (
    <Card style={[styles.stat, { backgroundColor: theme.primarySoft }]}>
      <ThemedText style={styles.statValue}>{value}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
        {label}
      </ThemedText>
    </Card>
  );
}

const styles = StyleSheet.create({
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  name: { fontSize: 28, lineHeight: 32, fontWeight: 800 },
  editLink: {
    alignSelf: 'flex-start',
  },
  edit: {
    gap: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  stats: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  stat: {
    flex: 1,
    gap: 0,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: 700,
  },
  goalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  guideline: {
    flexDirection: 'row',
    gap: Spacing.three,
    alignItems: 'flex-start',
  },
  guideIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
