import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  Check,
  CheckCheck,
  Loader2,
  Pencil,
  Pin,
  Reply,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PollCard, PollForm, usePolls } from '../components/polls';
import { AttachMenu, Icon, ICONS, SpecialCard, mapUrl } from '../components/attach';
import { EmojiIcon, PauseIcon, PlayIcon, STICKERS } from '../components/icons';
import { GestureRow, SendPreview, VoicePlayer } from '../components/chat-ux';
import { Dialog, DialogContent } from '../components/ui';
import { detectRecordedAudioMime } from '../lib/recording';

type Member = {
  user_id: string;
  display_name: string;
  avatar_path?: string | null;
  role?: string | null;
  username?: string | null;
};

type Message = {
  id: string;
  user_id: string;
  body: string | null;
  created_at: string;
  edited_at?: string | null;
  deleted_at?: string | null;
  reply_to_id?: string | null;
  [key: string]: unknown;
};

type ReactionRow = {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
};

type PinRow = {
  id: string;
  message_id: string;
  pinned_by: string;
  pinned_at: string;
  expires_at: string | null;
  duration_label: string | null;
};

type RealtimePayload<T = Record<string, unknown>> = {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: Partial<T>;
  old: Partial<T>;
};

type MediaKind = 'image' | 'video' | 'audio' | 'file';

type MessageMeta = {
  reply?: { id: string; author: string; text: string };
  media?: {
    path: string;
    kind: MediaKind;
    name: string;
    mime: string;
    duration?: number;
  };
};

type ResolvedMedia = {
  path: string;
  url?: string;
  kind: MediaKind;
  duration?: number;
  name?: string;
};

type LegacyMediaRow = {
  id?: string;
  messageId: string | null;
  userId: string | null;
  path: string;
  url?: string;
  kind: MediaKind;
  duration?: number;
  createdAt: string | null;
};

const QUICK_EMOJIS = ['❤️', '😂', '🥺', '👍', '🔥', '✨', '🌸', '🤍'];
const ALL_EMOJIS = '🙏 🙈 🔚 👋 🎄 👎 🙂‍↔️ 😁 🤚 😉 💯 💫 🤝 😃 😹 😜 🛒 🥇 😀 ✅ 🥺 💻 ✋ 🫥 😂 😞 😊 😔 😕 🆗 🤔 🥹 🤪 🫪 🥲 😋 😛 😍 🙄 😌 😬 🤗 😮‍💨 🫤 🧡 💚 💛 🩵 💜 🖤 ❤️ 👍 🔥 ✨ 🌸 🤍'.split(' ');
const REACTION_OPTIONS = ['❤️', '😂', '🥺', '👍', '🔥', '✨'];
const PIN_DURATIONS: Array<{ label: string; hours: number | null }> = [
  { label: '24 hours', hours: 24 },
  { label: '3 days', hours: 72 },
  { label: '7 days', hours: 168 },
  { label: 'Custom', hours: null },
];

function errText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>;
    if (typeof e.message === 'string' && e.message) return e.message;
    if (typeof e.error_description === 'string' && e.error_description) return e.error_description;
    if (typeof e.details === 'string' && e.details) return e.details;
  }
  return fallback;
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function kindFromMimeOrName(mimeOrName: string): MediaKind {
  if (/(^file$|pdf|msword|officedocument|ms-excel|ms-powerpoint|text\/|zip|\.(docx?|xlsx?|pptx?|txt|csv)$)/i.test(mimeOrName)) return 'file';
  const s = (mimeOrName || '').toLowerCase();
  if (s.startsWith('video') || /\.(mp4|webm|mov|m4v)(\?|$)/.test(s)) return 'video';
  if (s.startsWith('audio') || /\.(webm|mp3|m4a|ogg|wav|aac)(\?|$)/.test(s)) return 'audio';
  return 'image';
}

export function parseBody(raw: string | null | undefined): { meta: MessageMeta; text: string } {
  if (!raw) return { meta: {}, text: '' };
  if (raw.startsWith('[[META]]')) {
    const nl = raw.indexOf('\n');
    const jsonPart = nl === -1 ? raw.slice(8) : raw.slice(8, nl);
    const textPart = nl === -1 ? '' : raw.slice(nl + 1);
    try {
      return { meta: JSON.parse(jsonPart) as MessageMeta, text: textPart };
    } catch {
      return { meta: {}, text: raw };
    }
  }
  if (raw.trim().startsWith('{')) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const path =
        (obj['storage_path'] as string | undefined) ||
        (obj['path'] as string | undefined) ||
        (obj['url'] as string | undefined) ||
        '';
      if (path) {
        return {
          meta: {
            media: {
              path,
              kind: kindFromMimeOrName(String(obj['kind'] ?? obj['mime'] ?? path)),
              name: String(obj['name'] ?? 'file'),
              mime: String(obj['mime'] ?? ''),
              duration: typeof obj['duration'] === 'number' ? obj['duration'] : undefined,
            },
          },
          text: String(obj['caption'] ?? ''),
        };
      }
    } catch {
      // ignore
    }
  }
  return { meta: {}, text: raw };
}

function serializeBody(meta: MessageMeta, text: string): string {
  const clean: MessageMeta = {};
  if (meta.reply) clean.reply = meta.reply;
  if (meta.media) clean.media = meta.media;
  if (!clean.reply && !clean.media) return text;
  return `[[META]]${JSON.stringify(clean)}\n${text}`;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

function formatDatePill(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startMsg = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startToday - startMsg) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function dateKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function num(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

export function ChatPage() {
  const [meId, setMeId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [reactions, setReactions] = useState<ReactionRow[]>([]);
  const [pins, setPins] = useState<PinRow[]>([]);
  const [legacyMedia, setLegacyMedia] = useState<LegacyMediaRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const [showEmoji, setShowEmoji] = useState(false);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [pinPickerFor, setPinPickerFor] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [, setOnlineUserIds] = useState<Record<string, string>>({});
  const [typingIds, setTypingIds] = useState<string[]>([]);
  const [lastReadAtByUser, setLastReadAtByUser] = useState<Record<string, string>>({});
  const [newBelow, setNewBelow] = useState(0);

  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const [showPollForm, setShowPollForm] = useState(false);
  const { polls, load: loadPolls } = usePolls('polls-chat');
  useEffect(() => {
    if (atBottomRef.current) bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [polls.length, loading]);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingSentRef = useRef(false);
  const displayNameRef = useRef<(userId: string) => string>(() => 'Member');

  const memberById = useMemo(() => {
    const map: Record<string, Member> = {};
    for (const m of members) map[m.user_id] = m;
    return map;
  }, [members]);

  const displayName = useCallback(
    (userId: string) => memberById[userId]?.display_name ?? 'Member',
    [memberById],
  );
  displayNameRef.current = displayName;

  const messageById = useMemo(() => {
    const map: Record<string, Message> = {};
    for (const m of messages) map[m.id] = m;
    return map;
  }, [messages]);

  const legacyByMessageId = useMemo(() => {
    const map: Record<string, LegacyMediaRow[]> = {};
    for (const row of legacyMedia) {
      if (row.messageId) {
        if (!map[row.messageId]) map[row.messageId] = [];
        map[row.messageId].push(row);
      }
    }
    return map;
  }, [legacyMedia]);

  const legacyById = useMemo(() => {
    const map: Record<string, LegacyMediaRow> = {};
    for (const row of legacyMedia) if (row.id) map[row.id] = row;
    return map;
  }, [legacyMedia]);

  const unlinkedLegacy = useMemo(
    () => legacyMedia.filter((row) => !row.messageId),
    [legacyMedia],
  );

  const activePins = useMemo(() => {
    const now = Date.now();
    return pins
      .filter((p) => !p.expires_at || new Date(p.expires_at).getTime() > now)
      .sort((a, b) => b.pinned_at.localeCompare(a.pinned_at));
  }, [pins]);

  const reactionsByMessage = useMemo(() => {
    const map: Record<string, ReactionRow[]> = {};
    for (const r of reactions) {
      if (!map[r.message_id]) map[r.message_id] = [];
      map[r.message_id].push(r);
    }
    return map;
  }, [reactions]);

  const pinByMessage = useMemo(() => {
    const map: Record<string, PinRow> = {};
    for (const p of activePins) {
      if (!map[p.message_id]) map[p.message_id] = p;
    }
    return map;
  }, [activePins]);

  useEffect(() => {
    let active = true;
    async function boot() {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      if (!active) return;
      if (!uid) {
        window.location.replace('/auth');
        return;
      }
      setMeId(uid);

      const { data: memberRows, error: membersError } = await supabase
        .from('members')
        .select('user_id, display_name, avatar_path, role, username');
      if (!active) return;
      if (membersError) setError(membersError.message);
      else setMembers((memberRows ?? []) as Member[]);

      await Promise.all([loadInitialMessages(), loadReactions(), loadPins(), loadLegacyMedia()]);
    }
    void boot();
    return () => {
      active = false;
    };
  }, []);

  async function loadInitialMessages() {
    setLoading(true);
    setError(null);
    const { data, error: fetchError } = await supabase
      .from('messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (fetchError) {
      setError(fetchError.message);
      setLoading(false);
      return;
    }
    const rows = ((data ?? []) as Message[]).reverse();
    setMessages(rows);
    setHasOlder((data ?? []).length === 100);
    setLoading(false);
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }));
  }

  async function loadReactions() {
    const { data, error: rErr } = await supabase.from('message_reactions').select('*');
    if (!rErr && data) setReactions(data as ReactionRow[]);
  }

  async function loadPins() {
    const { data, error: pErr } = await supabase.from('message_pins').select('*');
    if (!pErr && data) setPins(data as PinRow[]);
  }

  async function loadLegacyMedia() {
    try {
      const { data, error: mediaError } = await supabase.from('media_items').select('*').limit(500);
      if (mediaError || !data) return;
      const parsed: LegacyMediaRow[] = [];
      for (const row of data as Array<Record<string, unknown>>) {
        const messageId = str(row['message_id']) || str(row['messageId']) || null;
        const userId = str(row['user_id']) || null;
        const rawPath =
          str(row['storage_path']) ||
          str(row['path']) ||
          str(row['file_path']) ||
          str(row['media_path']) ||
          str(row['url']) ||
          str(row['file_url']) ||
          str(row['media_url']);
        if (!rawPath) continue;
        const isHttp = rawPath.startsWith('http');
        const kindRaw = str(row['kind']) || str(row['media_type']) || str(row['type']) || rawPath;
        parsed.push({
          id: str(row['id']) || undefined,
          messageId,
          userId,
          path: rawPath,
          url: isHttp ? rawPath : undefined,
          kind: kindFromMimeOrName(kindRaw),
          duration: num(row['duration']) ?? num(row['duration_seconds']),
          createdAt: str(row['created_at']) || null,
        });
      }
      setLegacyMedia(parsed);
    } catch {
      // ignore
    }
  }

  async function jumpToMessage(id: string) {
    let target = messages.find((m) => m.id === id);
    if (!target) {
      const { data, error: err } = await supabase.from('messages').select('*').eq('id', id).single();
      if (err || !data) {
        setError('That message is no longer available.');
        return;
      }
      target = data as Message;
      setMessages((current) => {
        if (current.some((m) => m.id === target!.id)) return current;
        return [...current, target!].sort((a, b) => a.created_at.localeCompare(b.created_at));
      });
      await new Promise((r) => setTimeout(r, 80));
    }
    setHighlightId(id);
    const el = document.getElementById(`msg-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => setHighlightId((h) => (h === id ? null : h)), 2800);
  }

  useEffect(() => {
    if (loading || messages.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('message');
    if (!targetId) return;
    if (messages.some((m) => m.id === targetId)) {
      void jumpToMessage(targetId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  useEffect(() => {
    if (!meId) return;

    const applyMessage = (payload: RealtimePayload<Message>) => {
      if (payload.eventType === 'INSERT') {
        const row = payload.new as Message;
        if (!row?.id) return;
        setMessages((current) => {
          if (current.some((m) => m.id === row.id)) return current;
          return [...current, row].sort((a, b) => a.created_at.localeCompare(b.created_at));
        });
        if (row.user_id !== meId && !atBottomRef.current) setNewBelow((n) => n + 1);
        else requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
      } else if (payload.eventType === 'UPDATE') {
        const row = payload.new as Message;
        if (!row?.id) return;
        setMessages((c) => c.map((m) => (m.id === row.id ? { ...m, ...row } : m)));
      } else if (payload.eventType === 'DELETE') {
        const old = payload.old as { id?: string };
        if (old?.id) setMessages((c) => c.filter((m) => m.id !== old.id));
      }
    };

    const applyReaction = (payload: RealtimePayload<ReactionRow>) => {
      if (payload.eventType === 'INSERT') {
        const row = payload.new as ReactionRow;
        setReactions((current) => {
          const filtered = current.filter((r) => !(r.message_id === row.message_id && r.user_id === row.user_id));
          return [...filtered, row];
        });
      } else if (payload.eventType === 'UPDATE') {
        const row = payload.new as ReactionRow;
        setReactions((current) => current.map((r) => (r.id === row.id ? row : r)));
      } else if (payload.eventType === 'DELETE') {
        const old = payload.old as Partial<ReactionRow>;
        if (old?.id) setReactions((c) => c.filter((r) => r.id !== old.id));
      }
    };

    const applyPin = (payload: RealtimePayload<PinRow>) => {
      if (payload.eventType === 'INSERT') {
        const row = payload.new as PinRow;
        setPins((current) => (current.some((p) => p.id === row.id) ? current : [...current, row]));
      } else if (payload.eventType === 'DELETE') {
        const old = payload.old as { id?: string };
        if (old?.id) setPins((c) => c.filter((p) => p.id !== old.id));
      } else if (payload.eventType === 'UPDATE') {
        const row = payload.new as PinRow;
        setPins((current) => current.map((p) => (p.id === row.id ? row : p)));
      }
    };

    const channel = supabase
      .channel(`chat:${meId}`, { config: { presence: { key: meId } } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (p) => applyMessage(p as RealtimePayload<Message>))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (p) => applyReaction(p as RealtimePayload<ReactionRow>))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_pins' }, (p) => applyPin(p as RealtimePayload<PinRow>))
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [meId]);

  // Presence (online, typing, read ticks). Everyone must join the same channel to see each other.
  useEffect(() => {
    if (!meId) return;
    const channel = supabase.channel('chat-room', { config: { presence: { key: meId } } });
    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() as Record<string, Array<{ user_id?: string; typing?: boolean; last_read_at?: string }>>;
        const online: Record<string, string> = {};
        const typing: string[] = [];
        const reads: Record<string, string> = {};
        Object.values(state).forEach((entries) => entries.forEach((entry) => {
          if (!entry.user_id) return;
          online[entry.user_id] = displayNameRef.current(entry.user_id);
          if (entry.typing && entry.user_id !== meId) typing.push(entry.user_id);
          if (entry.last_read_at) reads[entry.user_id] = entry.last_read_at;
        }));
        setOnlineUserIds(online);
        setTypingIds(Array.from(new Set(typing)));
        setLastReadAtByUser((prev) => ({ ...prev, ...reads }));
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            user_id: meId,
            online_at: new Date().toISOString(),
            typing: false,
            last_read_at: new Date().toISOString(),
          });
        }
      });

    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      typingSentRef.current = false;
      void supabase.removeChannel(channel);
    };
  }, [meId]);

  useEffect(() => {
    if (typingIds.length > 0 && atBottomRef.current) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [typingIds]);

  useEffect(() => {
    if (!meId || !channelRef.current || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    void channelRef.current.track({
      user_id: meId,
      display_name: displayName(meId),
      online_at: new Date().toISOString(),
      typing: false,
      last_read_at: latest.created_at,
    });
  }, [messages, meId, displayName]);

  // Opening the chat (or receiving a message while it is on screen) marks it as read.
  const latestMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (!meId || !latestMessageId) return;
    const markSeen = async () => {
      if (document.visibilityState !== 'visible') return;
      const { error: readError } = await supabase.rpc('mark_read', { p_message_id: latestMessageId });
      if (readError) console.error('[chat] mark read failed', readError);
      await supabase
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('user_id', meId)
        .is('read_at', null)
        .in('type', ['message', 'reply', 'reaction']);
    };
    void markSeen();
    document.addEventListener('visibilitychange', markSeen);
    return () => document.removeEventListener('visibilitychange', markSeen);
  }, [meId, latestMessageId]);

  useEffect(() => {
    let cancelled = false;
    async function resolveUrls() {
      const paths = new Set<string>();
      for (const msg of messages) {
        const { meta } = parseBody(msg.body);
        if (meta.media?.path) paths.add(meta.media.path);
      }
      for (const row of legacyMedia) if (!row.url && row.path) paths.add(row.path);
      for (const path of paths) {
        if (cancelled || signedUrls[path] || path.startsWith('http')) continue;
        const cleaned = path.replace(/^\/+/, '');
        const candidates = [cleaned];
        if (cleaned.startsWith('media/')) candidates.push(cleaned.slice(6));
        for (const c of candidates) {
          const { data, error: sErr } = await supabase.storage.from('media').createSignedUrl(c, 86400);
          if (!sErr && data?.signedUrl && !cancelled) {
            setSignedUrls((prev) => ({ ...prev, [path]: data.signedUrl, [c]: data.signedUrl }));
            break;
          }
        }
      }
    }
    void resolveUrls();
    return () => { cancelled = true; };
  }, [messages, legacyMedia, signedUrls]);

  async function loadOlder() {
    if (loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    const oldest = messages[0].created_at;
    const { data, error: olderError } = await supabase
      .from('messages')
      .select('*')
      .lt('created_at', oldest)
      .order('created_at', { ascending: false })
      .limit(50);
    if (olderError) {
      setError(olderError.message);
      setLoadingOlder(false);
      return;
    }
    const rows = ((data ?? []) as Message[]).reverse();
    setHasOlder((data ?? []).length === 50);
    setMessages((current) => [...rows, ...current]);
    setLoadingOlder(false);
  }

  async function pushMessageToServer(cleanBody: string, replyToId?: string | null) {
    if (!meId) return;
    const payload: Record<string, unknown> = { user_id: meId, body: cleanBody };
    if (replyToId) payload.reply_to_id = replyToId;
    const { data: inserted, error: insertError } = await supabase
      .from('messages')
      .insert(payload)
      .select()
      .single();
    if (insertError) throw insertError;
    const row = inserted as Message;
    setMessages((current) => {
      if (current.some((m) => m.id === row.id)) return current;
      return [...current, row].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
  }

  async function handleSubmit(event?: FormEvent) {
    event?.preventDefault();
    if (!meId || sending) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      const meta: MessageMeta = {};
      let replyId: string | null = null;
      if (replyingTo) {
        const parsedReply = parseBody(replyingTo.body);
        meta.reply = {
          id: replyingTo.id,
          author: displayName(replyingTo.user_id),
          text: parsedReply.meta.media ? `[${parsedReply.meta.media.kind}]` : parsedReply.text.slice(0, 120),
        };
        replyId = replyingTo.id;
      }
      await pushMessageToServer(serializeBody(meta, trimmed), replyId);
      setText('');
      setReplyingTo(null);
      setShowEmoji(false);
      broadcastTyping(false);
    } catch (err) {
      setError(errText(err, 'Could not send message.'));
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSubmit();
    }
  }

  function broadcastTyping(isTyping: boolean) {
    // Only send changes: an update on every keystroke gets rate limited.
    if (!meId || !channelRef.current || typingSentRef.current === isTyping) return;
    typingSentRef.current = isTyping;
    void channelRef.current.track({
      user_id: meId,
      display_name: displayName(meId),
      online_at: new Date().toISOString(),
      typing: isTyping,
      last_read_at: messages[messages.length - 1]?.created_at ?? new Date().toISOString(),
    });
  }

  function handleTextChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setText(event.target.value);
    broadcastTyping(true);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => broadcastTyping(false), 1800);
  }

  async function handleDelete(message: Message) {
    if (!meId || message.user_id !== meId) return;
    if (!window.confirm('Delete this message? You can restore it later.')) return;
    const { error: deleteError } = await supabase.rpc('soft_delete_message', { p_message_id: message.id });
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setMessages((c) => c.map((m) => (m.id === message.id ? { ...m, body: '', deleted_at: new Date().toISOString() } : m)));
    setReactions((c) => c.filter((r) => r.message_id !== message.id));
  }

  async function handleRestore(message: Message) {
    const { data, error: restoreError } = await supabase.rpc('restore_message', { p_message_id: message.id });
    if (restoreError) {
      setError(restoreError.message);
      return;
    }
    setMessages((c) => c.map((m) => (m.id === message.id ? { ...m, body: data as string, deleted_at: null } : m)));
  }

  async function saveEdit(message: Message) {
    const nextText = editText.trim();
    if (!nextText || !meId) {
      setEditingId(null);
      return;
    }
    const parsed = parseBody(message.body);
    const newBody = serializeBody(parsed.meta, nextText);
    const now = new Date().toISOString();
    setMessages((c) => c.map((m) => (m.id === message.id ? { ...m, body: newBody, edited_at: now } : m)));
    setEditingId(null);
    setEditText('');
    const { error: updateError } = await supabase
      .from('messages')
      .update({ body: newBody })
      .eq('id', message.id);
    if (updateError) {
      setError(updateError.message);
      await loadInitialMessages();
    }
  }

  async function toggleReaction(message: Message, emoji: string) {
    if (!meId) return;
    const existing = reactions.find((r) => r.message_id === message.id && r.user_id === meId);
    setReactionPickerFor(null);

    if (existing && existing.emoji === emoji) {
      // remove
      setReactions((c) => c.filter((r) => r.id !== existing.id));
      const { error: dErr } = await supabase.from('message_reactions').delete().eq('id', existing.id);
      if (dErr) {
        setError(dErr.message);
        await loadReactions();
      }
      return;
    }

    if (existing) {
      // change emoji
      setReactions((c) => c.map((r) => (r.id === existing.id ? { ...r, emoji } : r)));
      const { error: uErr } = await supabase.from('message_reactions').update({ emoji }).eq('id', existing.id);
      if (uErr) {
        setError(uErr.message);
        await loadReactions();
      }
      return;
    }

    // insert new
    const { data, error: iErr } = await supabase
      .from('message_reactions')
      .insert({ message_id: message.id, user_id: meId, emoji })
      .select()
      .single();
    if (iErr) {
      setError(iErr.message);
      await loadReactions();
    } else if (data) {
      setReactions((c) => [...c.filter((r) => !(r.message_id === message.id && r.user_id === meId)), data as ReactionRow]);
    }
  }

  async function pinMessage(message: Message, durationLabel: string, hours: number | null) {
    if (!meId) return;
    setPinPickerFor(null);
    let finalLabel = durationLabel;
    let finalHours = hours;
    if (hours === null) {
      const input = window.prompt('Pin for how many hours? (e.g. 12, 36, 48)', '24');
      if (!input) return;
      const parsedHours = Number(input);
      if (!Number.isFinite(parsedHours) || parsedHours <= 0) {
        setError('Enter a valid number of hours.');
        return;
      }
      finalHours = parsedHours;
      finalLabel = `${parsedHours} hours`;
    }
    const expiresAt = finalHours ? new Date(Date.now() + finalHours * 3600 * 1000).toISOString() : null;
    const { data, error: pErr } = await supabase
      .from('message_pins')
      .insert({
        message_id: message.id,
        pinned_by: meId,
        expires_at: expiresAt,
        duration_label: finalLabel,
      })
      .select()
      .single();
    if (pErr) {
      setError(pErr.message);
      await loadPins();
    } else if (data) {
      setPins((c) => [...c.filter((p) => p.id !== (data as PinRow).id), data as PinRow]);
    }
  }

  async function unpin(pinId: string) {
    setPins((c) => c.filter((p) => p.id !== pinId));
    const { error: dErr } = await supabase.from('message_pins').delete().eq('id', pinId);
    if (dErr) {
      setError(dErr.message);
      await loadPins();
    }
  }

  async function uploadAndSend(blob: Blob, filename: string, kind: MediaKind, duration?: number, caption: string = text) {
    if (!meId || uploading) return false;
    setUploading(true);
    setError(null);
    try {
      const ext = filename.includes('.') ? filename.split('.').pop() || 'bin' : kind === 'audio' ? 'webm' : kind === 'video' ? 'mp4' : 'jpg';
      const path = `${meId}/${Date.now()}-${makeId()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from('media').upload(path, blob, {
        contentType: blob.type || 'application/octet-stream',
        upsert: false,
      });
      if (uploadError) throw uploadError;
      const { data: signed } = await supabase.storage.from('media').createSignedUrl(path, 86400);
      if (signed?.signedUrl) setSignedUrls((prev) => ({ ...prev, [path]: signed.signedUrl }));
      try {
        if (kind !== 'file') await supabase.from('media_items').insert({
          user_id: meId,
          storage_path: path,
          caption: caption.trim() || null,
          kind,
          mime_type: blob.type || null,
        });
      } catch { /* optional */ }
      const meta: MessageMeta = {
        media: { path, kind, name: filename, mime: blob.type || '', duration },
      };
      let replyId: string | null = null;
      if (replyingTo) {
        replyId = replyingTo.id;
        const parsedReply = parseBody(replyingTo.body);
        meta.reply = {
          id: replyingTo.id,
          author: displayName(replyingTo.user_id),
          text: parsedReply.meta.media ? `[${parsedReply.meta.media.kind}]` : parsedReply.text.slice(0, 120),
        };
      }
      await pushMessageToServer(serializeBody(meta, caption.trim()), replyId);
      setText('');
      setReplyingTo(null);
      broadcastTyping(false);
      return true;
    } catch (err) {
      setError(errText(err, 'Upload failed.'));
      return false;
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  // Picked files wait in a preview. They are uploaded exactly as received, never resized.
  const [pending, setPending] = useState<File[]>([]);
  const [sendingFiles, setSendingFiles] = useState(false);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (files.length) setPending(files);
    event.target.value = '';
  }

  async function sendPending(caption: string) {
    setSendingFiles(true);
    const failed: File[] = [];
    for (const [i, file] of pending.entries()) {
      const kind = file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'image' : 'file';
      if (!(await uploadAndSend(file, file.name, kind, undefined, i === 0 ? caption : ''))) failed.push(file);
    }
    setPending(failed);
    setSendingFiles(false);
    if (failed.length) window.alert(`${failed.length} could not be sent. Please try again.`);
  }

  // Voice notes. One recording at a time; pausing keeps the same recording open.
  const [paused, setPaused] = useState(false);
  const [startingMic, setStartingMic] = useState(false);
  // A ref, not state: a second tap must be ignored before the screen has redrawn.
  const startingRef = useRef(false);
  const mountedRef = useRef(true);
  const clockRef = useRef({ startedAt: 0, pausedAt: 0, pausedMs: 0, discard: false });

  // The time comes from the clock, so it stays right even if the phone slows timers down.
  const spokenMs = () => {
    const t = clockRef.current;
    return (t.pausedAt || Date.now()) - t.startedAt - t.pausedMs;
  };

  function clearRecordTimer() {
    if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
  }

  // Leaving the chat must switch the microphone off without sending anything.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clockRef.current.discard = true;
      clearRecordTimer();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    };
  }, []);

  function togglePause() {
    const recorder = mediaRecorderRef.current;
    const t = clockRef.current;
    // A double tap on the mic must not pause the recording it has just started.
    if (!recorder || Date.now() - t.startedAt < 600) return;
    try {
      if (recorder.state === 'recording') {
        recorder.pause();
        t.pausedAt = Date.now();
        setPaused(true);
      } else if (recorder.state === 'paused') {
        recorder.resume();
        t.pausedMs += Date.now() - t.pausedAt;
        t.pausedAt = 0;
        setPaused(false);
      }
    } catch {
      setError('This phone could not pause the recording. You can still send or delete it.');
    }
  }

  function discardRecording() {
    clockRef.current.discard = true;
    stopRecording();
  }

  async function startRecording() {
    if (startingRef.current || recording || uploading) return;
    startingRef.current = true;
    setStartingMic(true);
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('NotSupportedError');
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const live = stream;
      const release = () => live.getTracks().forEach((track) => track.stop());
      if (!mountedRef.current) return release();
      // Keep the iPhone format preference that previously worked, then verify the
      // resulting container before upload instead of trusting the declared MIME.
      // Other phones keep MP4 first, which is working for them.
      const isApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
      const mimeType = (isApple ? ['audio/webm', 'audio/mp4'] : ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'])
        .find((type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) ?? '';
      const recorder = mimeType ? new MediaRecorder(live, { mimeType }) : new MediaRecorder(live);
      const chunks: Blob[] = [];
      recordedChunksRef.current = chunks;
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      let recorderFailed = false;
      recorder.onerror = () => {
        recorderFailed = true;
        clearRecordTimer();
        release();
        mediaRecorderRef.current = null;
        if (mountedRef.current) {
          setRecording(false);
          setPaused(false);
          setError('Recording was interrupted. Please try again.');
        }
      };
      const send = async () => {
        try {
          if (clockRef.current.discard) return;
          const recorded = new Blob(chunks);
          if (recorded.size === 0) {
            if (mountedRef.current) setError('No audio was captured. Check microphone access and try again.');
            return;
          }
          const header = new Uint8Array(await recorded.slice(0, 16).arrayBuffer());
          const type = detectRecordedAudioMime(header, recorder.mimeType || chunks[0]?.type || mimeType);
          if (!type) {
            if (mountedRef.current) setError('This recording format could not be played. Please try recording again.');
            return;
          }
          const blob = new Blob(chunks, { type });
        const seconds = Math.max(1, Math.round(spokenMs() / 1000));
          const ext = type === 'audio/mp4' ? 'm4a' : type === 'audio/wav' ? 'wav' : type === 'audio/ogg' ? 'ogg' : 'webm';
          await uploadAndSend(blob, `voice-${Date.now()}.${ext}`, 'audio', seconds);
        } catch {
          if (mountedRef.current) setError('The recording could not be prepared. Please try again.');
        } finally {
          release();
          mediaRecorderRef.current = null;
        }
      };
      recorder.onstop = () => {
        clearRecordTimer();
        if (mountedRef.current) {
          setRecording(false);
          setPaused(false);
        }
        if (!recorderFailed) void send();
      };
      // Avoid fragmented, timesliced MP4/WebM output on iOS; stop emits the final
      // dataavailable event immediately before onstop, so no guessed delay is needed.
      if (isApple) recorder.start();
      else recorder.start(1000);
      clockRef.current = { startedAt: Date.now(), pausedAt: 0, pausedMs: 0, discard: false };
      setRecordSeconds(0);
      setPaused(false);
      setRecording(true);
      clearRecordTimer();
      recordTimerRef.current = window.setInterval(() => setRecordSeconds(Math.floor(spokenMs() / 1000)), 250);
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop());
      const name = (err as Error)?.name || 'Error';
      setError(name === 'NotAllowedError'
        ? 'The microphone is blocked for this app. Allow it in your iPhone or browser settings, then reopen the app.'
        : name === 'NotSupportedError'
          ? 'Voice recording is not supported in this browser.'
          : `Recording could not start (${name}).`);
    } finally {
      startingRef.current = false;
      setStartingMic(false);
    }
  }

  function stopRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    // recorder.onstop tidies up and sends.
    recorder.stop();
  }

  function handleScroll() {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 80;
    atBottomRef.current = nearBottom;
    if (nearBottom) setNewBelow(0);
  }

  function jumpToBottom() {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    setNewBelow(0);
  }

  function extractMediaForMessage(message: Message): ResolvedMedia[] {
    if (message.deleted_at) return [];
    const result: ResolvedMedia[] = [];
    const seen = new Set<string>();
    function add(item: { path: string; url?: string; kind: MediaKind; duration?: number; name?: string }) {
      if (!item.path) return;
      const key = item.url || item.path;
      if (seen.has(key)) return;
      seen.add(key);
      result.push(item);
    }
    const parsed = parseBody(message.body);
    if (parsed.meta.media) {
      const p = parsed.meta.media.path;
      const isHttp = p.startsWith('http');
      add({ path: p, url: isHttp ? p : signedUrls[p], kind: parsed.meta.media.kind, duration: parsed.meta.media.duration, name: parsed.meta.media.name });
    }
    const directPath = str(message['media_path']) || str(message['media_url']) || str(message['attachment_path']) || str(message['attachment_url']) || str(message['image_url']) || str(message['video_url']) || str(message['audio_url']) || str(message['file_url']) || str(message['storage_path']) || str(message['url']);
    if (directPath) {
      const isHttp = directPath.startsWith('http');
      const typeHint = str(message['media_type']) || str(message['kind']) || str(message['attachment_type']) || str(message['mime_type']) || directPath;
      add({ path: directPath, url: isHttp ? directPath : signedUrls[directPath], kind: kindFromMimeOrName(typeHint), duration: num(message['duration']) });
    }
    const linked = legacyByMessageId[message.id] ?? [];
    for (const row of linked) add({ path: row.path, url: row.url ?? signedUrls[row.path], kind: row.kind, duration: row.duration });
    const mediaId = str(message['media_id']) || str(message['attachment_id']);
    if (mediaId && legacyById[mediaId]) {
      const row = legacyById[mediaId];
      add({ path: row.path, url: row.url ?? signedUrls[row.path], kind: row.kind, duration: row.duration });
    }
    if (result.length === 0 && parsed.text.trim() === '' && message.created_at) {
      const msgTime = new Date(message.created_at).getTime();
      for (const row of unlinkedLegacy) {
        if (row.userId && row.userId !== message.user_id) continue;
        if (!row.createdAt) continue;
        const rowTime = new Date(row.createdAt).getTime();
        if (Math.abs(rowTime - msgTime) <= 20000) {
          add({ path: row.path, url: row.url ?? signedUrls[row.path], kind: row.kind, duration: row.duration });
        }
      }
    }
    return result;
  }

  // Location, contact and event messages are plain text, so previews stay readable.
  const [liveId, setLiveId] = useState<string | null>(null);
  const watchRef = useRef<{ watch: number; timer: number } | null>(null);
  function stopLive() {
    if (watchRef.current) {
      navigator.geolocation.clearWatch(watchRef.current.watch);
      window.clearTimeout(watchRef.current.timer);
      watchRef.current = null;
    }
    setLiveId(null);
  }
  useEffect(() => stopLive, []);

  async function sendSpecial(body: string) {
    try {
      await pushMessageToServer(serializeBody({}, body), null);
    } catch (err) {
      setError(errText(err, 'Could not send.'));
    }
  }

  function shareLocation(live: boolean) {
    const denied = () => setError('Could not get your location. Allow location access and try again.');
    if (!navigator.geolocation) return denied();
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      if (!live) return void sendSpecial(`📍 Current location\n${mapUrl(coords.latitude, coords.longitude)}`);
      stopLive();
      const until = new Date(Date.now() + 15 * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const make = (lat: number, lng: number) => `📍 Live location (until ${until})\n${mapUrl(lat, lng)}`;
      const { data, error: insertError } = await supabase.from('messages').insert({ user_id: meId, body: make(coords.latitude, coords.longitude) }).select().single();
      if (insertError || !data) return setError('Could not share live location.');
      setMessages((c) => (c.some((m) => m.id === data.id) ? c : [...c, data as Message]));
      let last = 0;
      const watch = navigator.geolocation.watchPosition(({ coords: c }) => {
        if (Date.now() - last < 15000) return;
        last = Date.now();
        const body = make(c.latitude, c.longitude);
        setMessages((all) => all.map((m) => (m.id === data.id ? { ...m, body } : m)));
        void supabase.from('messages').update({ body }).eq('id', data.id).then(() => undefined);
      }, denied, { enableHighAccuracy: true });
      watchRef.current = { watch, timer: window.setTimeout(stopLive, 15 * 60000) };
      setLiveId(data.id);
    }, denied, { enableHighAccuracy: true });
  }

  function renderMediaItem(item: ResolvedMedia) {
    const url = item.url || (item.path.startsWith('http') ? item.path : signedUrls[item.path]);
    if (!url) return <div style={{ fontSize: '12px', color: '#5a4d57' }}>Loading {item.kind}…</div>;
    if (item.kind === 'image') {
      return (
        <a href={url} target="_blank" rel="noreferrer" style={{ display: 'block' }}>
          <img src={url} alt={item.name || 'Shared image'} className="ols-media" style={{ maxHeight: '260px', borderRadius: '12px', display: 'block', objectFit: 'cover' }} />
        </a>
      );
    }
    if (item.kind === 'video') {
      return <video src={url} controls playsInline className="ols-media" style={{ width: '280px', borderRadius: '12px', display: 'block' }} />;
    }
    if (item.kind === 'file') {
      return <a href={url} target="_blank" rel="noreferrer" style={{ display: 'block', fontSize: '14px', textDecoration: 'underline' }}>📄 {item.name || 'Document'}</a>;
    }
    return (
      <div>
        <VoicePlayer src={url} seed={item.path} duration={item.duration} />
      </div>
    );
  }

  function replyTargetFor(message: Message): { id?: string; author?: string; text?: string } | null {
    const parsed = parseBody(message.body);
    if (message.reply_to_id) {
      const original = messageById[message.reply_to_id];
      if (original?.deleted_at) {
        return { id: original.id, author: displayName(original.user_id), text: 'This message has been deleted' };
      }
      if (original) {
        const p = parseBody(original.body);
        return {
          id: original.id,
          author: displayName(original.user_id),
          text: p.meta.media ? `[${p.meta.media.kind}]` : p.text.slice(0, 120),
        };
      }
      return {
        id: message.reply_to_id,
        author: parsed.meta.reply?.author ?? 'Member',
        text: parsed.meta.reply?.text ?? 'Message',
      };
    }
    if (parsed.meta.reply) return parsed.meta.reply;
    return null;
  }


  // Polls sit in the timeline by the time they were sent.
  const pollsBetween = (after: number, upTo: number) =>
    polls
      .filter((p) => Date.parse(p.created_at) > after && Date.parse(p.created_at) <= upTo)
      .map((p) => (
        <div key={p.id} style={{ display: 'flex', justifyContent: p.created_by === meId ? 'flex-end' : 'flex-start', marginBottom: '14px' }}>
          <PollCard poll={p} meId={meId} nameOf={displayName} load={loadPolls} />
        </div>
      ));
  const lastMessage = messages[messages.length - 1];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: '#fdf0f4', color: '#3a3038', fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
      <style>{`
        @keyframes ols-pop {
          0% { box-shadow: 0 0 0 0 rgba(201,111,130,0.75); background-color: #fbe9eb; }
          50% { box-shadow: 0 0 0 8px rgba(201,111,130,0.15); background-color: #fbe9eb; }
          100% { box-shadow: 0 0 0 0 rgba(201,111,130,0); background-color: transparent; }
        }
        @keyframes ols-dot { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }
        .ols-dot { width: 5px; height: 5px; border-radius: 999px; background: #897d87; animation: ols-dot 1.2s infinite; }
        .ols-highlight-pop { animation: ols-pop 2.2s ease-out; border-radius: 16px; }
        .ols-media { max-width: min(260px, calc(100vw - 96px)); height: auto; }
        .ols-voice { width: min(260px, calc(100vw - 96px)); overflow: hidden; }
        .ols-bubble { flex: 0 1 auto; max-width: 100%; overflow: hidden; overflow-wrap: anywhere; }
        .ols-more { display: none; border: none; background: transparent; padding: 4px 10px; font-size: 20px; line-height: 1; color: #5a4d57; }
        @media (hover: none) {
          .ols-more { display: block; }
          .ols-gesture { touch-action: pan-y; transition: transform 0.15s; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
          .ols-gesture .ols-actions { display: none !important; }
          .ols-gesture.ols-open .ols-actions { display: flex !important; }
        }
        @media (max-width: 640px) {
          .ols-list { padding: 12px !important; }
          .ols-row { flex-direction: column !important; align-items: flex-start !important; max-width: 90% !important; }
          .ols-row-self { align-items: flex-end !important; }
          .ols-actions { flex-wrap: wrap; }
          .ols-composer { margin: 0 8px 8px !important; }
          .ols-composer textarea { font-size: 16px !important; }
          .ols-hint-idle { display: none; }
        }
      `}</style>


      {/* Pinned messages bar */}
      {activePins.some((p) => !messageById[p.message_id]?.deleted_at) ? (
        <div style={{ borderBottom: '1px solid #e6d5d9', background: '#fffdfd', padding: '8px 20px', display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '128px', overflowY: 'auto' }}>
          {activePins.filter((p) => !messageById[p.message_id]?.deleted_at).map((pin) => {
            const msg = messageById[pin.message_id];
            const parsed = msg ? parseBody(msg.body) : { meta: {}, text: '' };
            const preview = msg
              ? parsed.meta.media
                ? `[${parsed.meta.media.kind}]`
                : parsed.text.slice(0, 70) || 'Message'
              : 'Message';
            const remaining = pin.expires_at
              ? Math.max(0, Math.round((new Date(pin.expires_at).getTime() - Date.now()) / 3600000))
              : null;
            return (
              <div key={pin.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', background: '#faf4ec', border: '1px solid #e6d5d9', borderRadius: '10px', padding: '6px 10px' }}>
                <button
                  type="button"
                  onClick={() => void jumpToMessage(pin.message_id)}
                  style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer', color: '#3a3038', padding: 0 }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#7a3b4a', display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <Pin size={12} /> Pinned by {displayName(pin.pinned_by)}
                    {remaining !== null ? <span style={{ fontWeight: 500, color: '#5a4d57' }}>· {remaining}h left</span> : null}
                  </div>
                  <div style={{ fontSize: '13px', color: '#3a3038', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{preview}</div>
                </button>
                <button type="button" title="Unpin" onClick={() => void unpin(pin.id)} style={{ border: 'none', background: 'transparent', color: '#5a4d57', cursor: 'pointer', padding: '4px' }}>
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Messages */}
      <div className="ols-list" ref={listRef} onScroll={handleScroll} style={{ flex: 1, overflowY: 'auto', padding: '18px 24px', display: 'flex', flexDirection: 'column', gap: '14px', minHeight: 0 }}>
        {hasOlder ? (
          <div style={{ textAlign: 'center' }}>
            <button type="button" onClick={() => void loadOlder()} disabled={loadingOlder} style={{ border: '1px solid #e6d5d9', background: '#ffffff', color: '#3a3038', borderRadius: '999px', padding: '6px 14px', fontSize: '13px', cursor: 'pointer' }}>
              {loadingOlder ? 'Loading…' : 'Load older messages'}
            </button>
          </div>
        ) : null}

        {loading ? (
          <div style={{ textAlign: 'center', color: '#5a4d57', padding: '24px' }}>Loading messages…</div>
        ) : messages.length === 0 && polls.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#5a4d57', padding: '32px' }}>No messages yet. Say something nice to start your space.</div>
        ) : (
          messages.map((message, index) => {
            const isSelf = message.user_id === meId;
            const parsed = parseBody(message.body);
            const mediaItems = extractMediaForMessage(message);
            const prev = index > 0 ? messages[index - 1] : null;
            const showDate = !prev || dateKey(prev.created_at) !== dateKey(message.created_at);
            const senderName = displayName(message.user_id);
            const isEditing = editingId === message.id;
            const replyTarget = replyTargetFor(message);
            const msgReactions = reactionsByMessage[message.id] ?? [];
            const activePin = pinByMessage[message.id];
            const otherReadTimes = Object.entries(lastReadAtByUser).filter(([uid]) => uid !== meId);
            const readByOthers = otherReadTimes.some(([, readAt]) => readAt >= message.created_at);

            // Group reactions by emoji
            const grouped: Record<string, ReactionRow[]> = {};
            for (const r of msgReactions) {
              if (!grouped[r.emoji]) grouped[r.emoji] = [];
              grouped[r.emoji].push(r);
            }

            return (
              <div key={message.id} className={highlightId === message.id ? 'ols-highlight-pop' : undefined} style={{ padding: highlightId === message.id ? '6px' : '0' }}>
                {pollsBetween(prev ? Date.parse(prev.created_at) : hasOlder ? Date.parse(message.created_at) : -Infinity, Date.parse(message.created_at))}
                {showDate ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', margin: '12px 0 18px' }}>
                    <div style={{ flex: 1, height: '1px', background: '#e6d5d9' }} />
                    <span style={{ background: '#f3e4e8', color: '#4f424c', borderRadius: '999px', padding: '4px 12px', fontSize: '12px', fontWeight: 600, border: '1px solid #e2cdd3' }}>
                      {formatDatePill(message.created_at)}
                    </span>
                    <div style={{ flex: 1, height: '1px', background: '#e6d5d9' }} />
                  </div>
                ) : null}

                <div id={`msg-${message.id}`} style={{ display: 'flex', flexDirection: 'column', alignItems: isSelf ? 'flex-end' : 'flex-start', gap: '4px' }}>
                  {!isSelf ? (
                    <span className="message-sender" style={{ fontSize: '12px', fontWeight: 600, color: '#5a4d57', marginLeft: '4px' }}>{senderName}</span>
                  ) : null}

                  {message.deleted_at ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', border: '1px dashed #d8c1c8', borderRadius: '18px', padding: '8px 14px' }}>
                      <em style={{ fontSize: '14px', color: '#897d87' }}>This message has been deleted</em>
                      {isSelf ? (
                        <button type="button" onClick={() => void handleRestore(message)} style={{ border: 'none', background: '#efe3d2', color: '#3a3038', borderRadius: '999px', padding: '4px 10px', fontSize: '12px', cursor: 'pointer' }}>Restore</button>
                      ) : null}
                    </div>
                  ) : (
                  <GestureRow onReply={() => { setReplyingTo(message); textareaRef.current?.focus(); }} className={isSelf ? 'ols-row ols-row-self' : 'ols-row'} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexDirection: isSelf ? 'row-reverse' : 'row', maxWidth: '85%' }}>
                    <div data-message-self={isSelf ? 'true' : 'false'} className={isSelf ? 'ols-bubble bubble-self' : 'ols-bubble bubble-other'} style={{ background: isSelf ? '#f6dce2' : '#ffffff', color: '#2f252c', border: isSelf ? '1px solid #e2bcc7' : '1px solid #e6d5d9', borderRadius: '18px', padding: '10px 14px', minWidth: '56px' }}>
                      {replyTarget ? (
                        <button
                          type="button"
                          onClick={() => replyTarget.id && void jumpToMessage(replyTarget.id)}
                          style={{ width: '100%', textAlign: 'left', border: 'none', cursor: 'pointer', background: '#faf4ec', borderLeft: '3px solid #c96f82', borderRadius: '8px', padding: '6px 10px', marginBottom: '8px', fontSize: '12px', color: '#3a3038' }}
                        >
                          <strong>{replyTarget.author}</strong>
                          <div style={{ color: '#5a4d57', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '240px' }}>
                            {replyTarget.text}
                          </div>
                        </button>
                      ) : null}

                      {mediaItems.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: parsed.text ? '8px' : '0' }}>
                          {mediaItems.map((item, i) => (
                            <div key={`${item.path}-${i}`}>{renderMediaItem(item)}</div>
                          ))}
                        </div>
                      ) : null}

                      {isEditing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={2} style={{ width: '240px', borderRadius: '10px', border: '1px solid #d8c1c8', padding: '6px 8px', fontSize: '14px', color: '#2f252c', background: '#ffffff' }} />
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                            <button type="button" onClick={() => { setEditingId(null); setEditText(''); }} style={{ border: 'none', background: '#efe3d2', color: '#3a3038', borderRadius: '999px', padding: '4px 10px', fontSize: '12px', cursor: 'pointer' }}>Cancel</button>
                            <button type="button" onClick={() => void saveEdit(message)} style={{ border: 'none', background: '#c96f82', color: '#ffffff', borderRadius: '999px', padding: '4px 10px', fontSize: '12px', cursor: 'pointer' }}>Save</button>
                          </div>
                        </div>
                      ) : parsed.text ? (
                        <div style={{ fontSize: '15px', lineHeight: 1.5, color: '#2f252c', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{SpecialCard({ text: parsed.text }) ?? parsed.text}</div>
                      ) : null}

                      {message.edited_at && message.edited_at !== message.created_at && !isEditing && !parsed.text.startsWith('📍 Live') ? (
                        <span style={{ fontSize: '10px', color: '#5a4d57', marginLeft: '6px' }}>edited</span>
                      ) : null}
                    </div>

                    {/* Action icons */}
                    <div className="ols-actions" style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#5a4d57' }}>
                      <button type="button" title="React" onClick={() => setReactionPickerFor(reactionPickerFor === message.id ? null : message.id)} style={{ border: 'none', background: '#ffffff', borderRadius: '999px', padding: '5px', cursor: 'pointer', color: '#5a4d57' }}>
                        <Smile size={14} />
                      </button>
                      <button type="button" title="Reply" onClick={() => { setReplyingTo(message); textareaRef.current?.focus(); }} style={{ border: 'none', background: '#ffffff', borderRadius: '999px', padding: '5px', cursor: 'pointer', color: '#5a4d57' }}>
                        <Reply size={14} />
                      </button>
                      <button type="button" title={activePin ? 'Pinned' : 'Pin'} onClick={() => setPinPickerFor(pinPickerFor === message.id ? null : message.id)} style={{ border: 'none', background: activePin ? '#fbe9eb' : '#ffffff', borderRadius: '999px', padding: '5px', cursor: 'pointer', color: activePin ? '#b0485f' : '#5a4d57' }}>
                        <Pin size={14} />
                      </button>
                      {isSelf ? (
                        <>
                          <button type="button" title="Edit" onClick={() => { setEditingId(message.id); setEditText(parsed.text); }} style={{ border: 'none', background: '#ffffff', borderRadius: '999px', padding: '5px', cursor: 'pointer', color: '#5a4d57' }}>
                            <Pencil size={14} />
                          </button>
                          <button type="button" title="Delete" onClick={() => void handleDelete(message)} style={{ border: 'none', background: '#ffffff', borderRadius: '999px', padding: '5px', cursor: 'pointer', color: '#b83b4a' }}>
                            <Trash2 size={14} />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </GestureRow>

                  )}

                  {/* Reactions row */}
                  {Object.keys(grouped).length > 0 ? (
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '2px' }}>
                      {Object.entries(grouped).map(([emoji, rows]) => {
                        const mine = rows.some((r) => r.user_id === meId);
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void toggleReaction(message, emoji)}
                            title={rows.map((r) => displayName(r.user_id)).join(', ')}
                            style={{
                              border: mine ? '1px solid #c96f82' : '1px solid #e6d5d9',
                              background: mine ? '#fbe9eb' : '#faf4ec',
                              borderRadius: '999px',
                              padding: '2px 8px',
                              fontSize: '12px',
                              color: '#3a3038',
                              cursor: 'pointer',
                            }}
                          >
                            {emoji} {rows.length}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* Reaction picker */}
                  {reactionPickerFor === message.id ? (
                    <div style={{ display: 'flex', gap: '6px', background: '#ffffff', border: '1px solid #e6d5d9', borderRadius: '999px', padding: '4px 8px', boxShadow: '0 2px 8px rgba(58,48,56,0.08)' }}>
                      {REACTION_OPTIONS.map((emoji) => (
                        <button key={emoji} type="button" onClick={() => void toggleReaction(message, emoji)} style={{ border: 'none', background: 'transparent', fontSize: '16px', cursor: 'pointer', padding: '2px' }}>
                          {emoji}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {/* Pin duration picker */}
                  {pinPickerFor === message.id ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', background: '#ffffff', border: '1px solid #e6d5d9', borderRadius: '12px', padding: '6px', boxShadow: '0 2px 8px rgba(58,48,56,0.08)' }}>
                      <div style={{ fontSize: '11px', color: '#5a4d57', padding: '0 4px' }}>Pin for…</div>
                      {PIN_DURATIONS.map((d) => (
                        <button
                          key={d.label}
                          type="button"
                          onClick={() => void pinMessage(message, d.label, d.hours)}
                          style={{ border: 'none', background: '#faf4ec', color: '#3a3038', borderRadius: '8px', padding: '4px 10px', fontSize: '12px', cursor: 'pointer', textAlign: 'left' }}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {/* Timestamp + read status */}
                  <div className="message-meta" style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#5a4d57', marginTop: '2px' }}>
                    <span>{formatTime(message.created_at)}</span>
                    {isSelf ? (
                      readByOthers ? <CheckCheck size={13} color="#c96f82" aria-label="Read" /> : <Check size={13} color="#5a4d57" aria-label="Sent" />
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })
        )}
        {!loading ? pollsBetween(lastMessage ? Date.parse(lastMessage.created_at) : -Infinity, Infinity) : null}
        {typingIds.length > 0 ? (
          <div aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontStyle: 'italic', color: '#897d87' }}>
            <span>{typingIds.map(displayName).join(', ')} {typingIds.length === 1 ? 'is' : 'are'} typing</span>
            <span aria-hidden="true" style={{ display: 'inline-flex', gap: '3px' }}>
              {[0, 1, 2].map((i) => <span key={i} className="ols-dot" style={{ animationDelay: `${i * 0.2}s` }} />)}
            </span>
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      {newBelow > 0 ? (
        <div style={{ textAlign: 'center', padding: '6px' }}>
          <button type="button" onClick={jumpToBottom} style={{ border: 'none', background: '#c96f82', color: '#ffffff', borderRadius: '999px', padding: '6px 14px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
            {newBelow} new {newBelow === 1 ? 'message' : 'messages'}
          </button>
        </div>
      ) : null}

      {error ? (
        <div role="alert" style={{ margin: '0 20px 8px', background: '#fbe9eb', border: '1px solid #efc6cb', color: '#9f2d3c', borderRadius: '12px', padding: '8px 12px', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} style={{ border: 'none', background: 'transparent', color: '#9f2d3c', cursor: 'pointer' }}><X size={14} /></button>
        </div>
      ) : null}

      {replyingTo ? (
        <div style={{ margin: '0 20px 8px', background: '#faf4ec', border: '1px solid #e6d5d9', borderLeft: '3px solid #c96f82', borderRadius: '12px', padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#3a3038' }}>Replying to {displayName(replyingTo.user_id)}</div>
            <div style={{ fontSize: '12px', color: '#5a4d57', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {parseBody(replyingTo.body).text || '[media]'}
            </div>
          </div>
          <button type="button" onClick={() => setReplyingTo(null)} style={{ border: 'none', background: 'transparent', color: '#5a4d57', cursor: 'pointer' }}><X size={16} /></button>
        </div>
      ) : null}

      <form data-composer onSubmit={handleSubmit} className="composer ols-composer" style={{ margin: '0 20px 10px', padding: '8px', background: '#ffffff', border: '1px solid #d8c1c8', borderRadius: '24px', display: 'flex', alignItems: 'center', gap: '4px' }}>
        <AttachMenu
          onFiles={handleFileChange}
          onPoll={() => setShowPollForm(true)}
          onText={(t) => void sendSpecial(t)}
          onLocation={shareLocation}
        />
        {uploading ? <Loader2 size={17} className="animate-spin" /> : null}
        {liveId ? <button type="button" onClick={stopLive} style={{ border: 'none', background: '#fbe9eb', color: '#9f2d3c', borderRadius: '999px', padding: '6px 10px', fontSize: '12px' }}>Stop live</button> : null}
        {recording ? <button type="button" onClick={discardRecording} aria-label="Delete recording" style={{ border: 'none', background: '#fbe9eb', borderRadius: '999px', width: '36px', height: '36px', flexShrink: 0 }}>🗑️</button> : null}
        {recording || startingMic ? (
          <div role="status" style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 4px', fontSize: '15px', color: '#2f252c', whiteSpace: 'nowrap', overflow: 'hidden' }}>
            {startingMic ? (
              <><Loader2 size={16} className="animate-spin" /> Starting mic…</>
            ) : (
              <>
                <span aria-hidden style={{ width: '10px', height: '10px', borderRadius: '999px', flexShrink: 0, background: paused ? '#9b8f97' : '#d92d4a' }} />
                <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')}</span>
                <span style={{ color: '#5a4d57', fontSize: '13px' }}>{paused ? 'Paused' : 'Recording'}</span>
              </>
            )}
          </div>
        ) : (
          <textarea ref={textareaRef} value={text} onChange={handleTextChange} onKeyDown={handleKeyDown} placeholder="Message" rows={1} style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', resize: 'none', background: 'transparent', color: '#2f252c', fontSize: '15px', lineHeight: '1.4', maxHeight: '96px', padding: '6px 4px', fontFamily: 'inherit' }} />
        )}
        <div style={{ position: 'relative', display: recording || startingMic ? 'none' : undefined }}>
          <button type="button" title="Emoji" onClick={() => setShowEmoji((s) => !s)} style={{ border: 'none', background: '#faf4ec', color: '#3a3038', borderRadius: '999px', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <EmojiIcon className="h-9 w-9" />
          </button>
          {showEmoji ? (
            <div style={{ position: 'absolute', bottom: '44px', right: 0, background: '#ffffff', border: '1px solid #e6d5d9', borderRadius: '14px', padding: '8px', display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '6px', width: 'min(280px, calc(100vw - 32px))', maxHeight: '220px', overflowY: 'auto', boxShadow: '0 4px 14px rgba(58,48,56,0.12)', zIndex: 20 }}>
              {STICKERS.map((src, i) => (
                <button key={src} type="button" aria-label={`Send sticker ${i + 1}`} onClick={() => { setShowEmoji(false); void sendSpecial(`[sticker ${i + 1}]`); }} style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer' }}>
                  <img src={src} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '1', objectFit: 'contain', borderRadius: '8px' }} />
                </button>
              ))}
              {ALL_EMOJIS.map((emoji) => (
                <button key={emoji} type="button" onClick={() => setText((t) => `${t}${emoji}`)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>{emoji}</button>
              ))}
            </div>
          ) : null}
        </div>
        <button type="button" title={!recording ? 'Record voice message' : paused ? 'Continue recording' : 'Pause recording'} aria-label={!recording ? 'Record voice message' : paused ? 'Continue recording' : 'Pause recording'} disabled={startingMic} onPointerDown={(e) => e.preventDefault()} onClick={recording ? togglePause : () => void startRecording()} style={{ flexShrink: 0, touchAction: 'manipulation', border: 'none', background: recording ? '#fbe9eb' : '#faf4ec', color: recording ? '#b83b4a' : '#3a3038', borderRadius: '999px', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          {!recording ? <Icon src={ICONS.mic} /> : paused ? <PlayIcon className="h-5 w-5" /> : <PauseIcon className="h-5 w-5" />}
        </button>
        <button type={recording ? 'button' : 'submit'} onClick={recording ? (e) => { e.preventDefault(); stopRecording(); } : undefined} className="send-button" aria-label="Send" disabled={!recording && (sending || !text.trim())} style={{ border: 'none', background: !recording && (sending || !text.trim()) ? '#e7c7cf' : '#c96f82', color: '#ffffff', borderRadius: '999px', width: '38px', height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: !recording && (sending || !text.trim()) ? 'default' : 'pointer' }}>
          {sending ? <Loader2 size={17} className="animate-spin" /> : <Icon src={ICONS.send} size={38} />}
        </button>
      </form>

      {pending.length ? <SendPreview files={pending} initial={text} busy={sendingFiles} onCancel={() => setPending([])} onSend={(c) => void sendPending(c)} /> : null}

      <Dialog open={showPollForm} onOpenChange={setShowPollForm}>
        <DialogContent title="Create poll" className="max-h-[85dvh] overflow-y-auto">
          <div className="mt-4">
            <PollForm
              onCreated={async () => {
                setShowPollForm(false);
                atBottomRef.current = true;
                await loadPolls();
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      <div className="ols-hint-idle" style={{ padding: '0 24px 10px', fontSize: '12px', color: '#5a4d57', textAlign: 'center' }}>
        Enter to send · Shift + Enter for a new line · Attach photos or videos with the image button
      </div>
    </div>
  );
}

export const Chat = ChatPage;
export default ChatPage;

