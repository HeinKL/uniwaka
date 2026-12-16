import { AppIcon } from '@/components/app-icon';
import { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSwipeDown } from '@/components/swipe-down';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

/** Keep in sync with the `reports.reason` check in migration 0007. */
const REASONS = [
  { value: 'unsafe_driving', label: 'Unsafe driving' },
  { value: 'no_show', label: 'Didn’t show up' },
  { value: 'behaviour', label: 'Rude or inappropriate' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'other', label: 'Something else' },
] as const;
type Reason = (typeof REASONS)[number]['value'];

export type ReportPerson = { id: string; name: string; role: string };

/**
 * "Report a problem" with someone on a ride. Reports go to the Uniwaka team's admin dashboard;
 * the person isn't told who reported them. `people` are the others on the ride (never you).
 */
export function ReportSheet({
  tripId,
  people,
  onClose,
}: {
  tripId: string;
  people: ReportPerson[];
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [who, setWho] = useState<string | null>(people.length === 1 ? people[0].id : null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [anim]);
  const close = () => {
    Animated.timing(anim, {
      toValue: 0,
      duration: 200,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => onClose());
  };
  const swipe = useSwipeDown(close);
  const wide = width >= 700;

  const send = async () => {
    if (!who || !reason) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.from('reports').insert({
      reported_id: who,
      trip_id: tripId,
      reason,
      details: details.trim() || null,
    });
    setBusy(false);
    if (e) setError('Your report couldn’t be sent. Check your connection and try again.');
    else setSent(true);
  };

  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      {/* A Modal needs its own gesture root (Android) */}
      <GestureHandlerRootView style={styles.fill}>
        <View style={[styles.frame, wide && styles.frameWide]}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: anim }]}>
            <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={close} />
          </Animated.View>
          <Reanimated.View style={[wide ? styles.dragWide : styles.dragPhone, swipe.style]}>
            <Animated.View
              accessibilityViewIsModal
              style={[
                styles.sheet,
                wide ? styles.sheetWide : styles.sheetPhone,
                {
                  backgroundColor: theme.background,
                  paddingBottom: wide ? Spacing.three : insets.bottom + Spacing.three,
                  maxHeight: height * (wide ? 0.85 : 0.9),
                  opacity: wide ? anim : 1,
                  transform: [
                    {
                      translateY: anim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [wide ? 24 : height * 0.6, 0],
                      }),
                    },
                  ],
                },
              ]}>
              <GestureDetector gesture={swipe.gesture}>
                <View>
                  {wide ? null : (
                    <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />
                  )}
                  <View style={styles.header}>
                    <ThemedText style={styles.title}>Report a problem</ThemedText>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close"
                      onPress={close}
                      hitSlop={8}
                      style={({ pressed }) => [
                        styles.closeBtn,
                        { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
                      ]}>
                      <AppIcon name="close" size={16} />
                    </Pressable>
                  </View>
                </View>
              </GestureDetector>

              <ScrollView
                contentContainerStyle={styles.body}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                {sent ? (
                  <>
                    <Card style={{ backgroundColor: theme.primarySoft }}>
                      <ThemedText type="smallBold">Thanks for letting us know.</ThemedText>
                      <ThemedText type="small">
                        The Uniwaka team will look into it. They won’t tell the person who reported
                        them.
                      </ThemedText>
                    </Card>
                    <Button label="Done" onPress={close} />
                  </>
                ) : (
                  <>
                    <Card style={{ borderWidth: 1, borderColor: theme.danger }}>
                      <ThemedText type="small">
                        <ThemedText type="smallBold" style={{ color: theme.danger }}>
                          In danger right now? Call 111.
                        </ThemedText>{' '}
                        Reports go to the Uniwaka team, not the police.
                      </ThemedText>
                    </Card>

                    {people.length > 1 ? (
                      <View style={styles.group}>
                        <ThemedText type="smallBold">Who is it about?</ThemedText>
                        <View style={styles.chips}>
                          {people.map((p) => (
                            <Chip
                              key={p.id}
                              label={`${p.name} (${p.role})`}
                              selected={who === p.id}
                              onPress={() => setWho(p.id)}
                            />
                          ))}
                        </View>
                      </View>
                    ) : (
                      <ThemedText type="small" themeColor="textSecondary">
                        {`About ${people[0]?.name} (${people[0]?.role})`}
                      </ThemedText>
                    )}

                    <View style={styles.group}>
                      <ThemedText type="smallBold">What happened?</ThemedText>
                      <View style={styles.chips}>
                        {REASONS.map((r) => (
                          <Chip
                            key={r.value}
                            label={r.label}
                            selected={reason === r.value}
                            onPress={() => setReason(r.value)}
                          />
                        ))}
                      </View>
                    </View>

                    <Field
                      label="Details (optional)"
                      value={details}
                      onChangeText={setDetails}
                      placeholder="What happened, and when?"
                      multiline
                      maxLength={2000}
                    />

                    <ThemedText type="small" themeColor="textSecondary">
                      Only the Uniwaka team sees reports. The person isn’t told who reported them.
                    </ThemedText>
                    {error ? (
                      <ThemedText type="small" style={{ color: theme.danger }}>
                        {error}
                      </ThemedText>
                    ) : null}
                    <Button
                      label={busy ? 'Sending…' : 'Send report'}
                      onPress={send}
                      disabled={!who || !reason || busy}
                    />
                  </>
                )}
              </ScrollView>
            </Animated.View>
          </Reanimated.View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  frame: { flex: 1, justifyContent: 'flex-end' },
  frameWide: { justifyContent: 'center', alignItems: 'center', padding: Spacing.four },
  dragPhone: { width: '100%' },
  dragWide: { width: '100%', maxWidth: 560 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    width: '100%',
    paddingHorizontal: Spacing.three,
    boxShadow: '0 -8px 32px rgba(0,0,0,0.18)',
  },
  sheetPhone: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: Spacing.two },
  sheetWide: { borderRadius: 20, paddingTop: Spacing.three },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    marginBottom: Spacing.two,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.three,
  },
  title: { fontSize: 22, lineHeight: 28, fontWeight: 800, letterSpacing: -0.2 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { gap: Spacing.three, paddingBottom: Spacing.three },
  group: { gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
