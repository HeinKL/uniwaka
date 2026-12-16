import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';

import type { Ride } from '@/data/types';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { isMyRide, ME, myRequest } from '@/store/rides';
import { notify } from '@/utils/notify';

/** How far back chats are loaded (matches the trips the rides store loads). */
const HISTORY_DAYS = 30;

export type ChatMessage = {
  id: string;
  tripId: string;
  /** `ME` for my own messages, like everywhere else in the app */
  senderId: string;
  body: string;
  /** ISO timestamp from the database */
  at: string;
};

type MessageRow = {
  id: string;
  trip_id: string;
  sender_id: string;
  body: string;
  created_at: string;
};

type ChatContextValue = {
  /** Messages on one ride's chat, oldest first */
  messagesFor: (tripId: string) => ChatMessage[];
  /** Messages from others I haven't seen yet on that ride's chat */
  unreadCount: (tripId: string) => number;
  /** Ride ids with unread messages, newest message first */
  unreadTrips: () => string[];
  /** Sends a message; resolves true when it was saved */
  send: (tripId: string, body: string) => Promise<boolean>;
  /** Marks everything on that chat as seen (on this and my other devices) */
  markRead: (tripId: string) => void;
};

const ChatContext = createContext<ChatContextValue | null>(null);

/**
 * Whether I'm on this ride's chat: I'm driving it and have accepted someone, or I'm an accepted
 * rider. The database applies the same rule (`in_ride_chat()` in migration 0008).
 */
export function canChat(ride: Ride) {
  if (isMyRide(ride)) return ride.requests.some((q) => q.status === 'accepted');
  return myRequest(ride)?.status === 'accepted';
}

const ms = (iso: string) => new Date(iso).getTime();

/**
 * Chat between a driver and the riders they've accepted: one conversation per ride.
 * Row-level security means only my own chats are ever loaded, and stays live through Realtime.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const myId = session?.user.id ?? null;
  const [data, setData] = useState<{
    userId: string | null;
    messages: ChatMessage[];
    reads: Record<string, string>;
  }>({ userId: null, messages: [], reads: {} });

  const toMessage = (r: MessageRow, userId: string): ChatMessage => ({
    id: r.id,
    tripId: r.trip_id,
    senderId: r.sender_id === userId ? ME : r.sender_id,
    body: r.body,
    at: r.created_at,
  });

  const load = async (userId: string) => {
    const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
    const [msgs, reads] = await Promise.all([
      supabase
        .from('messages')
        .select('id, trip_id, sender_id, body, created_at')
        .gte('created_at', since)
        .order('created_at')
        .limit(2000)
        .returns<MessageRow[]>(),
      supabase
        .from('chat_reads')
        .select('trip_id, read_at')
        .returns<{ trip_id: string; read_at: string }[]>(),
    ]);
    if (msgs.error || reads.error) {
      console.warn('Failed to load chats:', (msgs.error ?? reads.error)?.message);
      return;
    }
    setData({
      userId,
      messages: (msgs.data ?? []).map((r) => toMessage(r, userId)),
      reads: Object.fromEntries((reads.data ?? []).map((r) => [r.trip_id, r.read_at])),
    });
  };
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (!myId) return;
    loadRef.current(myId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel('chat-live')
      // New messages arrive one by one (Realtime only sends the ones I'm allowed to read)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => {
        const row = p.new as MessageRow;
        setData((d) =>
          d.userId !== myId || d.messages.some((m) => m.id === row.id)
            ? d
            : { ...d, messages: [...d.messages, toMessage(row, myId)] },
        );
      })
      // Being accepted (or removed) changes which chats I can see, so reload them
      .on('postgres_changes', { event: '*', schema: 'public', table: 'seat_requests' }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => loadRef.current(myId), 500);
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [myId]);

  const current = myId && data.userId === myId ? data : null;
  const messages = current?.messages ?? [];
  const reads = current?.reads ?? {};

  const unreadOf = (tripId: string) => {
    const seen = reads[tripId] ? ms(reads[tripId]) : 0;
    return messages.filter((m) => m.tripId === tripId && m.senderId !== ME && ms(m.at) > seen);
  };

  const value: ChatContextValue = {
    messagesFor: (tripId) => messages.filter((m) => m.tripId === tripId),
    unreadCount: (tripId) => unreadOf(tripId).length,
    unreadTrips: () => {
      const latest = new Map<string, number>();
      for (const m of messages) {
        if (m.senderId !== ME) latest.set(m.tripId, ms(m.at));
      }
      return [...latest.entries()]
        .filter(([tripId]) => unreadOf(tripId).length > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([tripId]) => tripId);
    },
    send: async (tripId, body) => {
      const text = body.trim();
      if (!text || !myId) return false;
      const { data: row, error } = await supabase
        .from('messages')
        .insert({ trip_id: tripId, body: text })
        .select('id, trip_id, sender_id, body, created_at')
        .single<MessageRow>();
      if (error || !row) {
        notify('Couldn’t send your message', error?.message ?? 'Please try again.');
        return false;
      }
      setData((d) =>
        d.userId !== myId || d.messages.some((m) => m.id === row.id)
          ? d
          : { ...d, messages: [...d.messages, toMessage(row, myId)] },
      );
      return true;
    },
    markRead: (tripId) => {
      const unread = unreadOf(tripId);
      if (!myId || unread.length === 0) return;
      // The newest message's own (server) time, so a phone clock that's off can't hide messages
      const at = unread[unread.length - 1].at;
      setData((d) => (d.userId === myId ? { ...d, reads: { ...d.reads, [tripId]: at } } : d));
      supabase
        .from('chat_reads')
        .upsert({ trip_id: tripId, member_id: myId, read_at: at })
        .then(({ error }) => {
          if (error) console.warn('Failed to save chat read marker:', error.message);
        });
    },
  };

  return <ChatContext value={value}>{children}</ChatContext>;
}

export function useChat() {
  const ctx = use(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside ChatProvider');
  return ctx;
}
