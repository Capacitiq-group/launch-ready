// Central realtime-aware data store. Everything the three members share lives
// in Postgres; this provider mirrors the tables the UI needs and keeps them in
// sync through Supabase Realtime (postgres_changes) with refetch-on-change.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { useAuth } from './auth';
import { playChime } from './sound';
import type { Album, AlbumMedia, Member, MediaItem, Message, MessageMedia, NotificationRow, Preferences, ReadState, Reaction } from './types';
import { snippet } from './utils';
import { setInvalidateHandler, type Table } from './invalidate';

type ChangePayload = RealtimePostgresChangesPayload<Record<string, unknown>>;

/**
 * Shows a device notification. Android Chrome (and installed PWAs) throw on
 * `new Notification(...)`, so go through the service worker when there is one.
 */
async function showDeviceNotification(title: string, options: NotificationOptions): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        await registration.showNotification(title, { icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', ...options });
        return;
      }
    }
    new Notification(title, options);
  } catch {
    /* notifications unavailable */
  }
}

type DataContextValue = {
  ready: boolean;
  members: Member[];
  me: Member | null;
  memberById: Record<string, Member>;
  reactions: Reaction[];
  reactionsByMessage: Record<string, Reaction[]>;
  readStates: ReadState[];
  mediaItems: MediaItem[];
  mediaById: Record<string, MediaItem>;
  messageMedia: MessageMedia[];
  mediaIdsByMessage: Record<string, string[]>;
  albums: Album[];
  albumMedia: AlbumMedia[];
  albumMediaIds: Record<string, string[]>;
  notifications: NotificationRow[];
  unreadNotifications: number;
  unreadMessages: number;
  preferences: Preferences | null;
  realtimeState: 'connecting' | 'online' | 'offline';
  refreshUnread: () => void;
  markNotificationsRead: () => Promise<void>;
  updatePreferences: (patch: Partial<Preferences>) => Promise<void>;
  refreshAll: () => Promise<void>;
  reloadTable: (table: Table) => void;
};

const DataSupplier = createContext<DataContextValue | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [ready, setReady] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [readStates, setReadStates] = useState<ReadState[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [messageMedia, setMessageMedia] = useState<MessageMedia[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [albumMedia, setAlbumMedia] = useState<AlbumMedia[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [realtimeState, setRealtimeState] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const meRef = useRef<Member | null>(null);
  const membersRef = useRef<Member[]>([]);
  const prefsRef = useRef<Preferences | null>(null);
  const timers = useRef<Partial<Record<Table, number>>>({});

  const me = useMemo(() => members.find((m) => m.user_id === user?.id) ?? null, [members, user]);
  meRef.current = me;
  membersRef.current = members;
  prefsRef.current = preferences;

  const load = useCallback(async () => {
    const [membersRes, reactionsRes, readRes, mediaRes, messageMediaRes, albumsRes, albumMediaRes, notificationsRes, prefsRes, unreadRes] = await Promise.all([
      supabase.from('members').select('*').order('created_at', { ascending: true }),
      supabase.from('message_reactions').select('*'),
      supabase.from('member_read_state').select('*'),
      supabase.from('media_items').select('*').order('created_at', { ascending: false }),
      supabase.from('message_media').select('*'),
      supabase.from('albums').select('*').order('updated_at', { ascending: false }),
      supabase.from('album_media').select('*'),
      supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('member_preferences').select('*').maybeSingle(),
      supabase.rpc('unread_count'),
    ]);
    if (membersRes.data) setMembers(membersRes.data as Member[]);
    if (reactionsRes.data) setReactions(reactionsRes.data as Reaction[]);
    if (readRes.data) setReadStates(readRes.data as ReadState[]);
    if (mediaRes.data) setMediaItems(mediaRes.data as MediaItem[]);
    if (messageMediaRes.data) setMessageMedia(messageMediaRes.data as MessageMedia[]);
    if (albumsRes.data) setAlbums(albumsRes.data as Album[]);
    if (albumMediaRes.data) setAlbumMedia(albumMediaRes.data as AlbumMedia[]);
    if (notificationsRes.data) setNotifications(notificationsRes.data as NotificationRow[]);
    setPreferences((prefsRes.data as Preferences | null) ?? null);
    setUnreadMessages(Number(unreadRes.data ?? 0));
    setReady(true);
  }, []);

  const refreshUnread = useCallback(() => {
    void supabase.rpc('unread_count').then(({ data }) => setUnreadMessages(Number(data ?? 0)));
  }, []);

  const fetchTable = useCallback(
    async (table: Table): Promise<void> => {
      switch (table) {
        case 'members': {
          const { data } = await supabase.from('members').select('*').order('created_at', { ascending: true });
          if (data) setMembers(data as Member[]);
          break;
        }
        case 'message_reactions': {
          const { data } = await supabase.from('message_reactions').select('*');
          if (data) setReactions(data as Reaction[]);
          break;
        }
        case 'member_read_state': {
          const { data } = await supabase.from('member_read_state').select('*');
          if (data) setReadStates(data as ReadState[]);
          refreshUnread();
          break;
        }
        case 'media_items': {
          const { data } = await supabase.from('media_items').select('*').order('created_at', { ascending: false });
          if (data) setMediaItems(data as MediaItem[]);
          break;
        }
        case 'message_media': {
          const { data } = await supabase.from('message_media').select('*');
          if (data) setMessageMedia(data as MessageMedia[]);
          break;
        }
        case 'albums': {
          const { data } = await supabase.from('albums').select('*').order('updated_at', { ascending: false });
          if (data) setAlbums(data as Album[]);
          break;
        }
        case 'album_media': {
          const { data } = await supabase.from('album_media').select('*');
          if (data) setAlbumMedia(data as AlbumMedia[]);
          break;
        }
        case 'notifications': {
          const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100);
          if (data) setNotifications(data as NotificationRow[]);
          break;
        }
        case 'member_preferences': {
          const { data } = await supabase.from('member_preferences').select('*').maybeSingle();
          setPreferences((data as Preferences | null) ?? null);
          break;
        }
        case 'messages':
          refreshUnread();
          break;
      }
    },
    [refreshUnread],
  );

  // Realtime events arrive in bursts; coalesce them per table.
  const reloadTable = useCallback(
    (table: Table) => {
      window.clearTimeout(timers.current[table]);
      timers.current[table] = window.setTimeout(() => void fetchTable(table), 120);
    },
    [fetchTable],
  );

  // Screens call invalidate(...) after their own successful writes.
  useEffect(() => {
    setInvalidateHandler(async (tables) => {
      await Promise.all(Array.from(new Set(tables)).map((t) => fetchTable(t)));
    });
    return () => setInvalidateHandler(null);
  }, [fetchTable]);

  const refreshAll = useCallback(() => load(), [load]);

  // Initial load + realtime subscription, re-created when the signed-in user changes.
  useEffect(() => {
    setReady(false);
    if (!user) {
      setMembers([]);
      setReactions([]);
      setReadStates([]);
      setMediaItems([]);
      setMessageMedia([]);
      setAlbums([]);
      setAlbumMedia([]);
      setNotifications([]);
      setPreferences(null);
      setUnreadMessages(0);
      setReady(true);
      return;
    }
    void load().catch(() => setReady(true));

    const seenMessages = new Set<string>();
    const onChange = (table: Table, payload: ChangePayload) => {
      if (table === 'messages' && payload.eventType === 'INSERT') {
        const row = payload.new as Message;
        if (row.user_id !== user.id && !seenMessages.has(row.id)) {
          seenMessages.add(row.id);
          const prefs = prefsRef.current;
          const onChat = window.location.pathname.startsWith('/chat');
          const hidden = document.visibilityState === 'hidden';
          if (prefs?.notify_messages !== false && (hidden || !onChat)) {
            if (prefs?.sound_enabled !== false) playChime();
            if (prefs?.desktop_notifications && 'Notification' in window && Notification.permission === 'granted') {
              const name = membersRef.current.find((m) => m.user_id === row.user_id)?.display_name ?? 'Someone';
              void showDeviceNotification(`${name} · Our Little Space ♡`, { body: snippet(row.body, 90) || 'Sent a photo or video', tag: row.id });
            }
          }
        }
      }
      reloadTable(table);
    };

    const channel = supabase
      .channel(`space:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, (payload) => onChange('members', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (payload) => onChange('message_reactions', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'member_read_state' }, (payload) => onChange('member_read_state', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'media_items' }, (payload) => onChange('media_items', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_media' }, (payload) => onChange('message_media', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'albums' }, (payload) => onChange('albums', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'album_media' }, (payload) => onChange('album_media', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, (payload) => onChange('notifications', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'member_preferences' }, (payload) => onChange('member_preferences', payload))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (payload) => onChange('messages', payload));
    channel.subscribe((status, err) => {
      if (status === 'SUBSCRIBED') setRealtimeState('online');
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setRealtimeState('offline');
      else setRealtimeState('connecting');
      if (err) console.warn('realtime', status, err?.message);
    });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshUnread();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const onOnline = () => load().catch(() => undefined);
    window.addEventListener('online', onOnline);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      void supabase.removeChannel(channel);
    };
  }, [user, load, refreshUnread, reloadTable]);

  const markNotificationsRead = useCallback(async () => {
    if (!user) return;
    setNotifications((rows) => rows.map((n) => (n.read_at ? n : { ...n, read_at: new Date().toISOString() })));
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).eq('user_id', user.id);
    if (error) throw error;
  }, [user]);

  const updatePreferences = useCallback(
    async (patch: Partial<Preferences>) => {
      if (!user) return;
      const next = { user_id: user.id, ...patch } as Preferences;
      const { error } = await supabase.from('member_preferences').upsert(next, { onConflict: 'user_id' });
      if (error) throw error;
      setPreferences((current) => ({ ...(current ?? (next as Preferences)), ...patch } as Preferences));
    },
    [user],
  );

  const memberById = useMemo(() => Object.fromEntries(members.map((m) => [m.user_id, m])), [members]);
  const reactionsByMessage = useMemo(() => {
    const map: Record<string, Reaction[]> = {};
    for (const r of reactions) (map[r.message_id] ??= []).push(r);
    return map;
  }, [reactions]);
  const mediaById = useMemo(() => Object.fromEntries(mediaItems.map((m) => [m.id, m])), [mediaItems]);
  const mediaIdsByMessage = useMemo(() => {
    // Sort by position *within each message*: the same photo can be attached to
    // several messages (e.g. shared again from Media) with different positions.
    const rows: Record<string, MessageMedia[]> = {};
    for (const row of messageMedia) (rows[row.message_id] ??= []).push(row);
    const map: Record<string, string[]> = {};
    for (const [messageId, list] of Object.entries(rows)) map[messageId] = list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((r) => r.media_id);
    return map;
  }, [messageMedia]);
  const albumMediaIds = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const row of albumMedia) (map[row.album_id] ??= []).push(row.media_id);
    for (const id of Object.keys(map)) map[id]?.sort((a, b) => new Date(mediaById[a]?.created_at ?? 0).getTime() - new Date(mediaById[b]?.created_at ?? 0).getTime());
    return map;
  }, [albumMedia, mediaById]);

  const unreadNotifications = useMemo(() => notifications.filter((n) => !n.read_at).length, [notifications]);

  const value: DataContextValue = {
    ready,
    members,
    me,
    memberById,
    reactions,
    reactionsByMessage,
    readStates,
    mediaItems,
    mediaById,
    messageMedia,
    mediaIdsByMessage,
    albums,
    albumMedia,
    albumMediaIds,
    notifications,
    unreadNotifications,
    unreadMessages,
    preferences,
    realtimeState,
    refreshUnread,
    markNotificationsRead,
    updatePreferences,
    refreshAll,
    reloadTable,
  };

  return <DataSupplier.Provider value={value}>{children}</DataSupplier.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataSupplier);
  if (!ctx) throw new Error('useData must be used inside DataProvider');
  return ctx;
}

/** Convenience: the latest message of a thread, used by the home dashboard. */
export function useLatestMessages(limit = 5): Message[] {
  const [messages, setMessages] = useState<Message[]>([]);
  const { realtimeState } = useData();
  useEffect(() => {
    let alive = true;
    const fetchMessages = () => {
      void supabase
        .from('messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit)
        .then(({ data }) => {
          if (alive && data) setMessages((data as Message[]).slice().reverse());
        });
    };
    fetchMessages();
    const channel = supabase
      .channel(`latest:${limit}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, fetchMessages)
      .subscribe();
    return () => {
      alive = false;
      void supabase.removeChannel(channel);
    };
  }, [limit, realtimeState]);
  return messages;
}
