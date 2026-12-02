import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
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

import { ChatSheet } from '@/components/chat';
import { RequestCard } from '@/components/request-card';
import { useSwipeDown } from '@/components/swipe-down';
import { riderLook } from '@/components/ride-card';
import { ThemedText } from '@/components/themed-text';
import { Badge, Card } from '@/components/ui';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import type { Ride } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/store/chat';
import { isMyRide, isPast, ME, myRequest, riderStatus, useRides } from '@/store/rides';
import { formatDay, formatTime, formatTripTime } from '@/utils/format';
import { acceptedStops, freshPending, planRide } from '@/utils/timing';

// Screens can hide the bell while a card covers its corner (e.g. a selected ride on Home)
let bellHidden = false;
const bellListeners = new Set<() => void>();
const subscribeBell = (l: () => void) => {
  bellListeners.add(l);
  return () => {
    bellListeners.delete(l);
  };
};

/** Hide the 🔔 button while `hidden` is true (and while the calling screen is mounted). */
export function useHideBell(hidden: boolean) {
  useEffect(() => {
    if (!hidden) return;
    bellHidden = true;
    bellListeners.forEach((l) => l());
    return () => {
      bellHidden = false;
      bellListeners.forEach((l) => l());
    };
  }, [hidden]);
}

const byDate = (a: { departAt: string }, b: { departAt: string }) =>
  a.departAt.localeCompare(b.departAt);

/**
 * The app-wide 🔔 button: same bottom-right spot on every tab, with a red count of requests
 * waiting for my answer. It's the only place that count appears. Tapping it opens the
 * notifications panel over the current page.
 */
/** The 🔔 button and its panel. Place it anywhere; `NotificationsButton` floats it on the tabs. */
export function NotificationsBell() {
  const theme = useTheme();
  const { rides, now, routes, getRide } = useRides();
  const { unreadTrips, unreadCount } = useChat();
  const [open, setOpen] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const chatRide = chatId ? getRide(chatId) : undefined;
  const requests = rides
    .filter((r) => isMyRide(r) && !isPast(r, now))
    .reduce((n, r) => n + freshPending(routes, r, now).length, 0);
  const messages = unreadTrips().reduce((n, id) => n + unreadCount(id), 0);
  const count = requests + messages;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count ? `Notifications, ${count} new` : 'Notifications'}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.bell,
          { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.8 : 1 },
        ]}>
        <ThemedText style={styles.bellIcon}>🔔</ThemedText>
        <Badge count={count} style={styles.bellBadge} />
      </Pressable>
      {open ? (
        <NotificationsPanel
          onClose={() => setOpen(false)}
          onOpenChat={(id) => {
            setOpen(false);
            setChatId(id);
          }}
        />
      ) : null}
      {chatRide ? <ChatSheet ride={chatRide} onClose={() => setChatId(null)} /> : null}
    </>
  );
}

/** Size of the 🔔 button, so screens can line other buttons up with it. */
export const BELL_SIZE = 52;

/**
 * The app-wide 🔔: floats bottom-right on every tab. Home hides it (`useHideBell`) and places
 * its own `NotificationsBell` in its bottom row, so it lines up with Home's main button.
 */
export function NotificationsButton() {
  const insets = useSafeAreaInsets();
  const hidden = useSyncExternalStore(
    subscribeBell,
    () => bellHidden,
    () => false,
  );
  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.anchor,
        hidden && styles.hidden,
        { bottom: insets.bottom + BottomTabInset + Spacing.two },
      ]}>
      <View pointerEvents="box-none" style={styles.lane}>
        <NotificationsBell />
      </View>
    </View>
  );
}

/**
 * Everything new for me, in three plain sections: new chat messages, people asking to join my
 * rides (answer in one tap), and my own seat requests with a clear status label each.
 */
function NotificationsPanel({
  onClose,
  onOpenChat,
}: {
  onClose: () => void;
  onOpenChat: (rideId: string) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const { rides, now, routes, getRide, memberName } = useRides();
  const { unreadTrips, unreadCount, messagesFor } = useChat();
  const toAnswer = rides
    .filter((r) => isMyRide(r) && !isPast(r, now) && freshPending(routes, r, now).length > 0)
    .sort(byDate);
  const mySeats = rides.filter((r) => !isMyRide(r) && !isPast(r, now) && myRequest(r)).sort(byDate);
  const chats = unreadTrips().flatMap((id) => {
    const r = getRide(id);
    return r ? [r] : [];
  });

  const seatLine = (r: Ride) => {
    const req = myRequest(r)!;
    const first = r.driver.name.split(' ')[0];
    const plan = planRide(routes, r, [
      ...acceptedStops(r),
      ...(req.status === 'pending' && req.pickup
        ? [{ memberId: ME, place: req.pickup.place, spot: req.pickup.spot }]
        : []),
    ]);
    const stop = plan.stops.find((st) => st.memberId === ME);
    const status = riderStatus(routes, r, now);
    const tone = riderLook(status, theme).badge;
    const pickup = stop
      ? `${r.direction === 'toCampus' ? 'Pickup' : 'Drop-off'} about ${formatTime(stop.at.toISOString())} at ${stop.place}`
      : '';
    const base = {
      title: `Ride with ${first}`,
      when: `${formatDay(r.departAt)} · ${formatTripTime(r)}`,
      tone,
    };
    if (status === 'cancelled')
      return {
        ...base,
        label: 'Cancelled',
        detail: `${first} can’t drive. Tap to find another ride.`,
      };
    if (req.status === 'accepted') return { ...base, label: '✓ Accepted', detail: pickup };
    if (status === 'closed')
      return {
        ...base,
        label: 'No answer',
        detail: `${first} didn’t answer in time. Try another ride.`,
      };
    return { ...base, label: '⏳ Waiting', detail: `Waiting for ${first} to say yes. ${pickup}` };
  };

  // The backdrop fades and the panel slides up (and back down on close) as two separate motions
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 260,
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

  // Wide screens (web, tablets) get a centred card; phones a sheet from the bottom
  const wide = width >= 700;
  const waitingCount = toAnswer.reduce((n, r) => n + freshPending(routes, r, now).length, 0);
  const summary = [
    chats.length ? `${chats.length} new chat${chats.length === 1 ? '' : 's'}` : '',
    waitingCount ? `${waitingCount} waiting for your answer` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      {/* A Modal needs its own gesture root (Android) */}
      <GestureHandlerRootView style={styles.fill}>
        <View style={[styles.frame, wide && styles.frameWide]}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: anim }]}>
            <Pressable
              accessibilityLabel="Close notifications"
              style={StyleSheet.absoluteFill}
              onPress={close}
            />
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
                  maxHeight: height * (wide ? 0.8 : 0.85),
                  opacity: wide ? anim : 1,
                  transform: [
                    {
                      // Slide in / out (the finger's drag moves the wrapper around it)
                      translateY: anim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [wide ? 24 : height * 0.6, 0],
                      }),
                    },
                  ],
                },
              ]}>
              {/* Pull the handle or the title down to close */}
              <GestureDetector gesture={swipe.gesture}>
                <View>
                  {wide ? null : (
                    <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />
                  )}
                  <View style={styles.header}>
                    <View style={{ flex: 1 }}>
                      <ThemedText style={styles.title}>Notifications</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {summary || 'You’re all caught up'}
                      </ThemedText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close"
                      onPress={close}
                      hitSlop={8}
                      style={({ pressed }) => [
                        styles.closeBtn,
                        { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
                      ]}>
                      <ThemedText type="smallBold">✕</ThemedText>
                    </Pressable>
                  </View>
                </View>
              </GestureDetector>

              <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
                {toAnswer.length === 0 && mySeats.length === 0 && chats.length === 0 ? (
                  <View style={styles.empty}>
                    <ThemedText style={styles.emptyIcon}>🔔</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                      New messages, people asking to join your rides, and answers to your own
                      requests show up here.
                    </ThemedText>
                  </View>
                ) : null}

                {chats.length ? (
                  <Section title="💬 New messages">
                    <Card style={styles.rows}>
                      {chats.map((r, i) => {
                        const msgs = messagesFor(r.id);
                        const last = [...msgs].reverse().find((m) => m.senderId !== ME);
                        const n = unreadCount(r.id);
                        const from = last
                          ? last.senderId === r.driver.id
                            ? r.driver.name.split(' ')[0]
                            : memberName(last.senderId).split(' ')[0]
                          : '';
                        return (
                          <Row
                            key={r.id}
                            first={i === 0}
                            icon="💬"
                            tone={{ bg: theme.primarySoft, fg: theme.primary }}
                            title={`${from}${n > 1 ? ` · ${n} new` : ''}`}
                            lines={[
                              last?.body ?? '',
                              `${formatDay(r.departAt)} · ${formatTripTime(r)}`,
                            ]}
                            onPress={() => onOpenChat(r.id)}
                          />
                        );
                      })}
                    </Card>
                  </Section>
                ) : null}

                {toAnswer.length ? (
                  <Section
                    title="🚗 Asking to ride with you"
                    hint="Accept, or tap “Not this time”. You can undo an accept for a few seconds.">
                    {toAnswer.map((r) => (
                      <RequestCard key={r.id} ride={r} withRide />
                    ))}
                  </Section>
                ) : null}

                {mySeats.length ? (
                  <Section title="🙋 Your seat requests">
                    <Card style={styles.rows}>
                      {mySeats.map((r, i) => {
                        const n = seatLine(r);
                        return (
                          <Row
                            key={r.id}
                            first={i === 0}
                            tone={n.tone}
                            label={n.label}
                            title={n.title}
                            lines={[n.when, n.detail]}
                            onPress={() => {
                              onClose();
                              router.push({ pathname: '/ride/[id]', params: { id: r.id } });
                            }}
                          />
                        );
                      })}
                    </Card>
                  </Section>
                ) : null}
              </ScrollView>
            </Animated.View>
          </Reanimated.View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View>
        <ThemedText type="smallBold">{title}</ThemedText>
        {hint ? (
          <ThemedText type="small" themeColor="textSecondary">
            {hint}
          </ThemedText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** One tappable notification: an icon or a status label, a title and up to two short lines. */
function Row({
  first,
  icon,
  label,
  tone,
  title,
  lines,
  onPress,
}: {
  first: boolean;
  icon?: string;
  label?: string;
  tone: { bg: string; fg: string };
  title: string;
  lines: string[];
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border },
        pressed && { opacity: 0.6 },
      ]}>
      {icon ? (
        <View style={[styles.rowIcon, { backgroundColor: tone.bg }]}>
          <ThemedText style={{ color: tone.fg, fontWeight: 700 }}>{icon}</ThemedText>
        </View>
      ) : null}
      <View style={styles.rowText}>
        <View style={styles.rowTitle}>
          <ThemedText type="smallBold" style={{ flexShrink: 1 }} numberOfLines={1}>
            {title}
          </ThemedText>
          {label ? (
            <View style={[styles.label, { backgroundColor: tone.bg }]}>
              <ThemedText type="small" style={{ color: tone.fg, fontWeight: 700 }}>
                {label}
              </ThemedText>
            </View>
          ) : null}
        </View>
        {lines.filter(Boolean).map((l, i) => (
          <ThemedText
            key={i}
            type="small"
            themeColor={i === 0 ? 'text' : 'textSecondary'}
            numberOfLines={2}>
            {l}
          </ThemedText>
        ))}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        ›
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hidden: {
    display: 'none',
  },
  anchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  // Same width as page content, so the bell lines up with Home's bottom row on wide screens
  lane: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignItems: 'flex-end',
  },
  bell: {
    width: BELL_SIZE,
    height: BELL_SIZE,
    borderRadius: BELL_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
  bellIcon: {
    fontSize: 22,
  },
  bellBadge: {
    top: -4,
    right: -4,
  },
  fill: {
    flex: 1,
  },
  dragPhone: {
    width: '100%',
  },
  dragWide: {
    width: '100%',
    alignItems: 'center',
  },
  frame: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  frameWide: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
    width: '100%',
    paddingHorizontal: Spacing.three,
    boxShadow: '0 -8px 32px rgba(0,0,0,0.18)',
  },
  sheetPhone: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: Spacing.two,
  },
  sheetWide: {
    maxWidth: 560,
    borderRadius: 20,
    paddingTop: Spacing.three,
    boxShadow: '0 16px 48px rgba(0,0,0,0.25)',
  },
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
    gap: Spacing.two,
    paddingBottom: Spacing.three,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: 700,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    gap: Spacing.four,
    paddingBottom: Spacing.three,
  },
  section: {
    gap: Spacing.two,
  },
  label: {
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: 1,
  },
  rows: {
    paddingVertical: Spacing.one,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  emptyIcon: {
    fontSize: 32,
    lineHeight: 40,
  },
  center: {
    textAlign: 'center',
    maxWidth: 320,
  },
});
