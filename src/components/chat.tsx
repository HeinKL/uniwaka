import { AppIcon } from '@/components/app-icon';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSwipeDown } from '@/components/swipe-down';
import { ThemedText } from '@/components/themed-text';
import { Badge, Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { routeOf } from '@/data/campus';
import type { Ride } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { canChat, useChat } from '@/store/chat';
import { isMyRide, ME, useRides } from '@/store/rides';
import { formatDay, formatTime, formatTripTime } from '@/utils/format';

const first = (name: string) => name.split(' ')[0];

/** Who I'm chatting with on this ride: the driver (if it isn't me) and the accepted riders. */
function chatTitle(ride: Ride, name: (id: string) => string) {
  if (!isMyRide(ride)) return `Chat with ${first(ride.driver.name)}`;
  const riders = ride.requests.filter((q) => q.status === 'accepted');
  return riders.length === 1
    ? `Chat with ${first(name(riders[0].memberId))}`
    : 'Chat with your riders';
}

/**
 * "Message …" button with an unread count. Shown only once the driver has accepted the rider
 * (the chat is for the matched driver and riders); renders nothing otherwise.
 */
export function ChatButton({ ride }: { ride: Ride }) {
  const { memberName } = useRides();
  const { unreadCount } = useChat();
  const [open, setOpen] = useState(false);
  if (!canChat(ride)) return null;
  const unread = unreadCount(ride.id);
  const label = isMyRide(ride)
    ? chatTitle(ride, memberName).replace('Chat with', 'Message')
    : `Message ${first(ride.driver.name)}`;
  return (
    <>
      <View>
        <Button variant="secondary" icon="chat" label={label} onPress={() => setOpen(true)} />
        <Badge count={unread} style={styles.buttonBadge} />
      </View>
      {open ? <ChatSheet ride={ride} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** One ride's chat as a bottom sheet: the driver and their accepted riders. */
export function ChatSheet({ ride, onClose }: { ride: Ride; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const { memberName } = useRides();
  const { messagesFor, send, markRead } = useChat();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const swipe = useSwipeDown(onClose);

  const messages = messagesFor(ride.id);
  const driverId = isMyRide(ride) ? ME : ride.driver.id;
  const { from, to } = routeOf(ride);
  const people = [
    isMyRide(ride) ? 'You (driver)' : `${first(ride.driver.name)} (driver)`,
    ...ride.requests
      .filter((q) => q.status === 'accepted')
      .map((q) => (q.memberId === ME ? 'You' : first(memberName(q.memberId)))),
  ];

  // Reading the chat marks it read, including messages that arrive while it's open
  const lastId = messages[messages.length - 1]?.id;
  useEffect(() => {
    markRead(ride.id);
    // markRead is recreated each render; only re-run when a new message arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride.id, lastId]);

  const submit = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    const sent = await send(ride.id, draft);
    setSending(false);
    if (sent) setDraft('');
  };

  const wide = width >= 700;
  const open = canChat(ride);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.fill}>
        <KeyboardAvoidingView
          behavior="padding"
          style={[
            styles.frame,
            wide && styles.frameWide,
            { paddingTop: insets.top + Spacing.two },
          ]}>
          <Pressable
            accessibilityLabel="Close chat"
            style={[StyleSheet.absoluteFill, styles.backdrop]}
            onPress={onClose}
          />
          <Reanimated.View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              wide ? styles.sheetWide : styles.sheetPhone,
              {
                backgroundColor: theme.background,
                // Shrinks when the keyboard opens, so the header stays on screen
                flexBasis: height * (wide ? 0.75 : 0.88),
                flexShrink: 1,
                paddingBottom: wide ? Spacing.three : insets.bottom + Spacing.two,
              },
              swipe.style,
            ]}>
            {/* Pull the handle or the title down to close */}
            <GestureDetector gesture={swipe.gesture}>
              <View>
                {wide ? null : (
                  <View style={[styles.handle, { backgroundColor: theme.backgroundSelected }]} />
                )}
                <View style={styles.header}>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.title}>{chatTitle(ride, memberName)}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {formatDay(ride.departAt)} · {formatTripTime(ride)} · {from} → {to}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {people.join(', ')}
                    </ThemedText>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    onPress={onClose}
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
              ref={scroll}
              style={[styles.list, { borderColor: theme.border }]}
              contentContainerStyle={styles.listContent}
              keyboardShouldPersistTaps="handled"
              onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
              {messages.length === 0 ? (
                <View style={styles.empty}>
                  <AppIcon name="chat" size={36} themeColor="textSecondary" />
                  <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                    Say hi and sort out the details, like where exactly to wait. Everyone on this
                    ride can read the chat.
                  </ThemedText>
                </View>
              ) : null}
              {messages.map((m, i) => {
                const mine = m.senderId === ME;
                const prev = messages[i - 1];
                const newSender = !prev || prev.senderId !== m.senderId;
                // Only others' names are shown, so the driver here is never me
                const who =
                  m.senderId === driverId
                    ? `${first(ride.driver.name)} · Driver`
                    : first(memberName(m.senderId));
                return (
                  <View
                    key={m.id}
                    style={[
                      styles.msg,
                      mine ? styles.mine : styles.theirs,
                      newSender && i > 0 && styles.gap,
                    ]}>
                    {!mine && newSender ? (
                      <ThemedText type="small" themeColor="textSecondary" style={styles.who}>
                        {who}
                      </ThemedText>
                    ) : null}
                    <View
                      style={[
                        styles.bubble,
                        {
                          backgroundColor: mine ? theme.primary : theme.backgroundElement,
                        },
                      ]}>
                      <ThemedText style={{ color: mine ? theme.primaryText : theme.text }}>
                        {m.body}
                      </ThemedText>
                    </View>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.time}>
                      {formatTime(m.at)}
                    </ThemedText>
                  </View>
                );
              })}
            </ScrollView>

            {open ? (
              <View style={styles.composer}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="Message"
                  placeholderTextColor={theme.textSecondary}
                  multiline
                  maxLength={1000}
                  style={[
                    styles.input,
                    { backgroundColor: theme.backgroundElement, color: theme.text },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Send"
                  disabled={!draft.trim() || sending}
                  onPress={submit}
                  style={({ pressed }) => [
                    styles.send,
                    {
                      backgroundColor: theme.primary,
                      opacity: !draft.trim() || sending ? 0.4 : pressed ? 0.75 : 1,
                    },
                  ]}>
                  <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
                    Send
                  </ThemedText>
                </Pressable>
              </View>
            ) : (
              <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                You’re no longer on this ride, so you can’t send messages.
              </ThemedText>
            )}
          </Reanimated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  frame: { flex: 1, justifyContent: 'flex-end' },
  frameWide: { justifyContent: 'center', alignItems: 'center', padding: Spacing.four },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.4)' },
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
    paddingBottom: Spacing.two,
  },
  title: { fontSize: 22, lineHeight: 28, fontWeight: 800, letterSpacing: -0.2 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth },
  listContent: { paddingVertical: Spacing.three, gap: 2 },
  msg: { maxWidth: '80%' },
  mine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  theirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  gap: { marginTop: Spacing.two },
  who: { marginBottom: 2, marginLeft: Spacing.two },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  time: { fontSize: 11, lineHeight: 14, marginHorizontal: Spacing.two, marginTop: 2 },
  empty: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.five },
  center: { textAlign: 'center', alignSelf: 'center', maxWidth: 320 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 16,
  },
  send: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonBadge: { top: -6, right: -6 },
});
