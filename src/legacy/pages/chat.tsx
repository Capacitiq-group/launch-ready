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
  Bell,
  Check,
  CheckCheck,
  ImagePlus,
  Loader2,
  Mic,
  Pencil,
  Reply,
  Send,
  Smile,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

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
  [key: string]: unknown;
};

type RealtimePayload = {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: Partial<Message>;
  old: Partial<Message>;
};

type MediaKind = 'image' | 'video' | 'audio';

type MessageMeta = {
  reply?: { id: string; author: string; text: string };
  reactions?: Record<string, string[]>;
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

function errText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const e = err as {
      message?: unknown;
      error_description?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    if (typeof e.message === 'string' && e.message) return e.message;
    if (typeof e.error_description === 'string' && e.error_description) {
      return e.error_description;
    }
    if (typeof e.details === 'string' && e.details) return e.details;
    if (typeof e.hint === 'string' && e.hint) return e.hint;
  }
  return fallback;
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function kindFromMimeOrName(mimeOrName: string): MediaKind {
  const s = (mimeOrName || '').toLowerCase();
  if (s.startsWith('video') || /\.(mp4|webm|mov|m4v|quicktime)(\?|$)/.test(s)) return 'video';
  if (s.startsWith('audio') || /\.(webm|mp3|m4a|ogg|wav|aac)(\?|$)/.test(s)) return 'audio';
  return 'image';
}

function parseBody(raw: string | null | undefined): { meta: MessageMeta; text: string } {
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
        (obj['media_path'] as string | undefined) ||
        '';
      if (path) {
        const kindRaw = String(obj['kind'] ?? obj['mime'] ?? obj['type'] ?? '').toLowerCase();
        return {
          meta: {
            media: {
              path,
              kind: kindFromMimeOrName(kindRaw || path),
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
  if (meta.reactions && Object.keys(meta.reactions).length > 0) clean.reactions = meta.reactions;
  if (meta.media) clean.media = meta.media;
  if (!clean.reply && !clean.reactions && !clean.media) return text;
  return `[[META]]${JSON.stringify(clean)}\n${text}`;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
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
  return d.toLocaleDateString([], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function dateKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

const QUICK_EMOJIS = ['❤️', '😂', '🥺', '👍', '🔥', '✨', '🌸', '🤍'];
const REACTION_OPTIONS = ['❤️', '😂', '🥺', '👍', '🔥', '✨'];

export function ChatPage() {
  const [meId, setMeId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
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
  const [uploading, setUploading] = useState(false);

  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [onlineUserIds, setOnlineUserIds] = useState<Record<string, string>>({});
  const [typingNames, setTypingNames] = useState<string[]>([]);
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
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const memberById = useMemo(() => {
    const map: Record<string, Member> = {};
    for (const m of members) map[m.user_id] = m;
    return map;
  }, [members]);

  const displayName = useCallback(
    (userId: string) => memberById[userId]?.display_name ?? 'Member',
    [memberById],
  );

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
    for (const row of legacyMedia) {
      if (row.id) map[row.id] = row;
    }
    return map;
  }, [legacyMedia]);

  const unlinkedLegacy = useMemo(
    () => legacyMedia.filter((row) => !row.messageId),
    [legacyMedia],
  );

  // Initial boot: auth + members + messages + legacy media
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

      await loadInitialMessages();
      await loadLegacyMedia();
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

    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'auto' });
    });
  }

  async function loadLegacyMedia() {
    try {
      const { data, error: mediaError } = await supabase
        .from('media_items')
        .select('*')
        .limit(500);

      if (mediaError || !data) return;

      const parsed: LegacyMediaRow[] = [];

      for (const row of data as Array<Record<string, unknown>>) {
        const messageId =
          str(row['message_id']) ||
          str(row['messageId']) ||
          str(row['messages_id']) ||
          null;

        const userId = str(row['user_id']) || str(row['userId']) || null;

        const rawPath =
          str(row['storage_path']) ||
          str(row['path']) ||
          str(row['file_path']) ||
          str(row['media_path']) ||
          str(row['url']) ||
          str(row['file_url']) ||
          str(row['media_url']) ||
          str(row['src']);

        if (!rawPath) continue;

        const isHttp = rawPath.startsWith('http://') || rawPath.startsWith('https://');
        const kindRaw =
          str(row['kind']) ||
          str(row['media_type']) ||
          str(row['type']) ||
          str(row['mime_type']) ||
          str(row['mime']) ||
          rawPath;

        const kind = kindFromMimeOrName(kindRaw);
        const duration =
          num(row['duration']) ?? num(row['duration_seconds']) ?? undefined;

        parsed.push({
          id: str(row['id']) || undefined,
          messageId,
          userId,
          path: rawPath,
          url: isHttp ? rawPath : undefined,
          kind,
          duration,
          createdAt:
            str(row['created_at']) || str(row['createdAt']) || null,
        });
      }

      setLegacyMedia(parsed);
    } catch {
      // media_items optional
    }
  }

  // Scroll to ?message=<id>
  useEffect(() => {
    if (loading || messages.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('message');
    if (!targetId) return;

    if (messages.some((m) => m.id === targetId)) {
      setHighlightId(targetId);
      document
        .getElementById(`msg-${targetId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const timer = window.setTimeout(() => setHighlightId(null), 3500);
      return () => window.clearTimeout(timer);
    }
  }, [loading, messages]);

  // Realtime messages + presence
  useEffect(() => {
    if (!meId) return;

    const apply = (payload: RealtimePayload) => {
      if (payload.eventType === 'INSERT') {
        const row = payload.new as Message;
        if (!row?.id) return;
        setMessages((current) => {
          if (current.some((m) => m.id === row.id)) return current;
          return [...current, row].sort((a, b) =>
            a.created_at.localeCompare(b.created_at),
          );
        });
        if (row.user_id !== meId && !atBottomRef.current) {
          setNewBelow((n) => n + 1);
        } else {
          requestAnimationFrame(() => {
            bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
          });
        }
      } else if (payload.eventType === 'UPDATE') {
        const row = payload.new as Message;
        if (!row?.id) return;
        if (row.deleted_at) {
          setMessages((current) => current.filter((m) => m.id !== row.id));
        } else {
          setMessages((current) =>
            current.map((m) => (m.id === row.id ? { ...m, ...row } : m)),
          );
        }
      } else if (payload.eventType === 'DELETE') {
        const old = payload.old as { id?: string };
        if (old?.id) {
          setMessages((current) => current.filter((m) => m.id !== old.id));
        }
      }
    };

    const channel = supabase
      .channel(`chat:${meId}`, {
        config: { presence: { key: meId } },
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => apply(payload as unknown as RealtimePayload),
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() as Record<
          string,
          Array<{
            user_id?: string;
            display_name?: string;
            typing?: boolean;
            last_read_at?: string;
          }>
        >;

        const online: Record<string, string> = {};
        const typing: string[] = [];
        const reads: Record<string, string> = {};

        Object.values(state).forEach((entries) => {
          entries.forEach((entry) => {
            if (!entry.user_id) return;
            online[entry.user_id] = entry.display_name ?? displayName(entry.user_id);
            if (entry.typing && entry.user_id !== meId) {
              typing.push(entry.display_name ?? displayName(entry.user_id));
            }
            if (entry.last_read_at) reads[entry.user_id] = entry.last_read_at;
          });
        });

        setOnlineUserIds(online);
        setTypingNames(Array.from(new Set(typing)));
        setLastReadAtByUser((prev) => ({ ...prev, ...reads }));
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            user_id: meId,
            display_name: displayName(meId),
            online_at: new Date().toISOString(),
            typing: false,
            last_read_at: new Date().toISOString(),
          });
        }
      });

    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [meId, displayName]);

  // Track read receipt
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

  // Resolve signed URLs for any media path referenced by messages or legacy media
  useEffect(() => {
    let cancelled = false;

    async function signPath(path: string) {
      if (!path || path.startsWith('http://') || path.startsWith('https://')) return;
      if (signedUrls[path]) return;

      const cleaned = path.replace(/^\/+/, '');
      const candidates = [cleaned];
      if (cleaned.startsWith('media/')) {
        candidates.push(cleaned.slice('media/'.length));
      }

      for (const candidate of candidates) {
        const { data, error: signError } = await supabase.storage
          .from('media')
          .createSignedUrl(candidate, 60 * 60 * 24);
        if (!signError && data?.signedUrl && !cancelled) {
          setSignedUrls((prev) => ({
            ...prev,
            [path]: data.signedUrl,
            [candidate]: data.signedUrl,
          }));
          return;
        }
      }
    }

    void (async () => {
      const paths = new Set<string>();

      for (const msg of messages) {
        const { meta } = parseBody(msg.body);
        if (meta.media?.path) paths.add(meta.media.path);
      }

      for (const row of legacyMedia) {
        if (!row.url && row.path) paths.add(row.path);
      }

      for (const p of paths) {
        await signPath(p);
      }
    })();

    return () => {
      cancelled = true;
    };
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

  async function pushMessageToServer(cleanBody: string) {
    if (!meId) return;

    const { data: inserted, error: insertError } = await supabase
      .from('messages')
      .insert({ user_id: meId, body: cleanBody })
      .select()
      .single();

    if (insertError) throw insertError;

    const row = inserted as Message;
    setMessages((current) => {
      if (current.some((m) => m.id === row.id)) return current;
      return [...current, row].sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      );
    });

    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    });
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
      if (replyingTo) {
        const parsedReply = parseBody(replyingTo.body);
        meta.reply = {
          id: replyingTo.id,
          author: displayName(replyingTo.user_id),
          text: parsedReply.meta.media
            ? `[${parsedReply.meta.media.kind}]`
            : parsedReply.text.slice(0, 120),
        };
      }

      await pushMessageToServer(serializeBody(meta, trimmed));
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
    if (!meId || !channelRef.current) return;
    void channelRef.current.track({
      user_id: meId,
      display_name: displayName(meId),
      online_at: new Date().toISOString(),
      typing: isTyping,
      last_read_at:
        messages[messages.length - 1]?.created_at ?? new Date().toISOString(),
    });
  }

  function handleTextChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setText(event.target.value);
    broadcastTyping(true);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      broadcastTyping(false);
    }, 1800);
  }

  async function handleDelete(message: Message) {
    if (!meId || message.user_id !== meId) return;
    if (!window.confirm('Delete this message?')) return;

    setMessages((current) => current.filter((m) => m.id !== message.id));

    const { error: deleteError } = await supabase
      .from('messages')
      .delete()
      .eq('id', message.id);

    if (deleteError) {
      setError(deleteError.message);
      await loadInitialMessages();
    }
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

    setMessages((current) =>
      current.map((m) =>
        m.id === message.id ? { ...m, body: newBody, edited_at: now } : m,
      ),
    );
    setEditingId(null);
    setEditText('');

    const { error: updateError } = await supabase
      .from('messages')
      .update({ body: newBody, edited_at: now })
      .eq('id', message.id);

    if (updateError) {
      setError(updateError.message);
      await loadInitialMessages();
    }
  }

  async function toggleReaction(message: Message, emoji: string) {
    if (!meId) return;

    const parsed = parseBody(message.body);
    const reactions: Record<string, string[]> = { ...(parsed.meta.reactions ?? {}) };
    const current = new Set(reactions[emoji] ?? []);

    if (current.has(meId)) current.delete(meId);
    else current.add(meId);

    if (current.size === 0) delete reactions[emoji];
    else reactions[emoji] = Array.from(current);

    const nextMeta: MessageMeta = { ...parsed.meta, reactions };
    const nextBody = serializeBody(nextMeta, parsed.text);

    setMessages((list) =>
      list.map((m) => (m.id === message.id ? { ...m, body: nextBody } : m)),
    );
    setReactionPickerFor(null);

    const { error: reactError } = await supabase
      .from('messages')
      .update({ body: nextBody })
      .eq('id', message.id);

    if (reactError) {
      setError(reactError.message);
      await loadInitialMessages();
    }
  }

  async function uploadAndSend(
    blob: Blob,
    filename: string,
    kind: MediaKind,
    duration?: number,
  ) {
    if (!meId || uploading) return;
    setUploading(true);
    setError(null);

    try {
      const ext = filename.includes('.')
        ? filename.split('.').pop() || 'bin'
        : kind === 'audio'
          ? 'webm'
          : kind === 'video'
            ? 'mp4'
            : 'jpg';

      const path = `${meId}/${Date.now()}-${makeId()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('media')
        .upload(path, blob, {
          contentType: blob.type || 'application/octet-stream',
          upsert: false,
        });

      if (uploadError) throw uploadError;

      // Immediately resolve a signed URL so the sender sees the media right away
      const { data: signed } = await supabase.storage
        .from('media')
        .createSignedUrl(path, 60 * 60 * 24);
      if (signed?.signedUrl) {
        setSignedUrls((prev) => ({ ...prev, [path]: signed.signedUrl }));
      }

      // Best-effort insert into media_items so the Media page sees new uploads too
      try {
        await supabase.from('media_items').insert({
          user_id: meId,
          storage_path: path,
          caption: text.trim() || null,
          kind,
          mime_type: blob.type || null,
        });
      } catch {
        // Ignore if schema differs — chat still renders from message metadata
      }

      const meta: MessageMeta = {
        media: {
          path,
          kind,
          name: filename,
          mime: blob.type || '',
          duration,
        },
      };

      await pushMessageToServer(serializeBody(meta, text.trim()));

      setText('');
      setReplyingTo(null);
      broadcastTyping(false);
    } catch (err) {
      setError(errText(err, 'Upload failed.'));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;

    files.forEach((file) => {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) {
        setError('Only images and videos can be uploaded.');
        return;
      }
      void uploadAndSend(file, file.name, isVideo ? 'video' : 'image');
    });
  }

  async function startRecording() {
    if (recording || uploading) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType =
        typeof MediaRecorder !== 'undefined' &&
        MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : typeof MediaRecorder !== 'undefined' &&
              MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size > 0) {
          const ext = blob.type.includes('mp4') ? 'm4a' : 'webm';
          void uploadAndSend(
            blob,
            `voice-${Date.now()}.${ext}`,
            'audio',
            recordSeconds,
          );
        }
      };

      recorder.start();
      setRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission is required to record a voice message.');
    }
  }

  function stopRecording() {
    if (!recording) return;
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    try {
      mediaRecorderRef.current?.stop();
    } catch {
      // ignore
    }
    setRecording(false);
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
    const result: ResolvedMedia[] = [];
    const seen = new Set<string>();

    function add(item: {
      path: string;
      url?: string;
      kind: MediaKind;
      duration?: number;
      name?: string;
    }) {
      if (!item.path) return;
      const key = item.url || item.path;
      if (seen.has(key)) return;
      seen.add(key);
      result.push(item);
    }

    // 1. From message body [[META]] or JSON body
    const parsed = parseBody(message.body);
    if (parsed.meta.media) {
      const p = parsed.meta.media.path;
      const isHttp = p.startsWith('http://') || p.startsWith('https://');
      add({
        path: p,
        url: isHttp ? p : signedUrls[p],
        kind: parsed.meta.media.kind,
        duration: parsed.meta.media.duration,
        name: parsed.meta.media.name,
      });
    }

    // 2. Direct columns that may exist on messages (legacy schema)
    const directPath =
      str(message['media_path']) ||
      str(message['media_url']) ||
      str(message['attachment_path']) ||
      str(message['attachment_url']) ||
      str(message['image_url']) ||
      str(message['video_url']) ||
      str(message['audio_url']) ||
      str(message['file_url']) ||
      str(message['storage_path']) ||
      str(message['url']);

    if (directPath) {
      const isHttp =
        directPath.startsWith('http://') || directPath.startsWith('https://');
      const typeHint =
        str(message['media_type']) ||
        str(message['kind']) ||
        str(message['attachment_type']) ||
        str(message['mime_type']) ||
        directPath;
      add({
        path: directPath,
        url: isHttp ? directPath : signedUrls[directPath],
        kind: kindFromMimeOrName(typeHint),
        duration: num(message['duration']),
      });
    }

    // 3. Object / array columns: media / attachments
    const maybeMedia = message['media'];
    if (maybeMedia && typeof maybeMedia === 'object') {
      const obj = maybeMedia as Record<string, unknown>;
      const p = str(obj['path']) || str(obj['storage_path']) || str(obj['url']);
      if (p) {
        const isHttp = p.startsWith('http://') || p.startsWith('https://');
        add({
          path: p,
          url: isHttp ? p : signedUrls[p],
          kind: kindFromMimeOrName(
            str(obj['kind']) || str(obj['type']) || str(obj['mime']) || p,
          ),
          duration: num(obj['duration']),
        });
      }
    }

    const maybeAttachments = message['attachments'];
    if (Array.isArray(maybeAttachments)) {
      for (const att of maybeAttachments) {
        if (att && typeof att === 'object') {
          const obj = att as Record<string, unknown>;
          const p =
            str(obj['path']) ||
            str(obj['storage_path']) ||
            str(obj['url']) ||
            str(obj['media_url']);
          if (p) {
            const isHttp =
              p.startsWith('http://') || p.startsWith('https://');
            add({
              path: p,
              url: isHttp ? p : signedUrls[p],
              kind: kindFromMimeOrName(
                str(obj['kind']) || str(obj['type']) || str(obj['mime']) || p,
              ),
              duration: num(obj['duration']),
            });
          }
        }
      }
    }

    // 4. Linked media_items by message_id
    const linked = legacyByMessageId[message.id] ?? [];
    for (const row of linked) {
      add({
        path: row.path,
        url: row.url ?? signedUrls[row.path],
        kind: row.kind,
        duration: row.duration,
      });
    }

    // 5. Linked media_items by media_id / attachment_id
    const mediaId =
      str(message['media_id']) ||
      str(message['mediaId']) ||
      str(message['attachment_id']);
    if (mediaId && legacyById[mediaId]) {
      const row = legacyById[mediaId];
      add({
        path: row.path,
        url: row.url ?? signedUrls[row.path],
        kind: row.kind,
        duration: row.duration,
      });
    }

    // 6. Timestamp fallback for unlinked media_items when message has empty text
    if (result.length === 0 && parsed.text.trim() === '' && message.created_at) {
      const msgTime = new Date(message.created_at).getTime();
      for (const row of unlinkedLegacy) {
        if (row.userId && row.userId !== message.user_id) continue;
        if (!row.createdAt) continue;
        const rowTime = new Date(row.createdAt).getTime();
        if (Math.abs(rowTime - msgTime) <= 20000) {
          add({
            path: row.path,
            url: row.url ?? signedUrls[row.path],
            kind: row.kind,
            duration: row.duration,
          });
        }
      }
    }

    return result;
  }

  function renderMediaItem(item: ResolvedMedia) {
    const url =
      item.url ||
      (item.path.startsWith('http://') || item.path.startsWith('https://')
        ? item.path
        : signedUrls[item.path]);

    if (!url) {
      return (
        <div style={{ fontSize: '12px', color: '#6b5e68' }}>
          Loading {item.kind}…
        </div>
      );
    }

    if (item.kind === 'image') {
      return (
        <a href={url} target="_blank" rel="noreferrer">
          <img
            src={url}
            alt={item.name || 'Shared image'}
            style={{
              maxWidth: '260px',
              maxHeight: '260px',
              borderRadius: '12px',
              display: 'block',
              objectFit: 'cover',
            }}
          />
        </a>
      );
    }

    if (item.kind === 'video') {
      return (
        <video
          src={url}
          controls
          style={{ maxWidth: '280px', borderRadius: '12px', display: 'block' }}
        />
      );
    }

    return (
      <div style={{ minWidth: '220px' }}>
        <audio controls src={url} style={{ width: '100%' }} />
        {typeof item.duration === 'number' ? (
          <div style={{ fontSize: '11px', color: '#6b5e68', marginTop: '4px' }}>
            Voice note · {item.duration}s
          </div>
        ) : null}
      </div>
    );
  }

  const onlineCount = Object.keys(onlineUserIds).length || 1;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: '#fff9f8',
        color: '#3a3038',
        fontFamily:
          'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '18px 24px 14px',
          borderBottom: '1px solid #e6d5d9',
          background: '#fff9f8',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '14px',
          }}
        >
          <h1
            style={{
              margin: 0,
              fontSize: '24px',
              fontWeight: 600,
              color: '#3a3038',
              fontFamily: 'Georgia, "Times New Roman", serif',
            }}
          >
            Chat
          </h1>
          <button
            type="button"
            aria-label="Notifications"
            style={{
              border: 'none',
              background: 'transparent',
              color: '#5a4d57',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '999px',
            }}
          >
            <Bell size={18} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '999px',
                background: '#f5e1e5',
                border: '2px solid #ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#8a5563',
                fontWeight: 700,
                fontSize: '13px',
              }}
            >
              {getInitials(
                members.map((m) => m.display_name).join(' ') || 'Our Space',
              )}
            </div>
            <div>
              <div
                style={{
                  fontSize: '16px',
                  fontWeight: 600,
                  color: '#3a3038',
                  fontFamily: 'Georgia, "Times New Roman", serif',
                }}
              >
                The three of us
              </div>
              <div style={{ fontSize: '13px', color: '#6b5e68', marginTop: '2px' }}>
                {members.length > 0 ? members.length : 3} of 3 members ·{' '}
                {onlineCount} online · everything here is shared
              </div>
            </div>
          </div>

          <span
            style={{
              fontSize: '12px',
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: '#6b5e68',
            }}
          >
            LIVE
          </span>
        </div>
      </div>

      {/* Messages */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '18px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          minHeight: 0,
        }}
      >
        {hasOlder ? (
          <div style={{ textAlign: 'center' }}>
            <button
              type="button"
              onClick={() => void loadOlder()}
              disabled={loadingOlder}
              style={{
                border: '1px solid #e6d5d9',
                background: '#ffffff',
                color: '#5a4d57',
                borderRadius: '999px',
                padding: '6px 14px',
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              {loadingOlder ? 'Loading…' : 'Load older messages'}
            </button>
          </div>
        ) : null}

        {loading ? (
          <div style={{ textAlign: 'center', color: '#6b5e68', padding: '24px' }}>
            Loading messages…
          </div>
        ) : messages.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#6b5e68', padding: '32px' }}>
            No messages yet. Say something nice to start your space.
          </div>
        ) : (
          messages.map((message, index) => {
            const isSelf = message.user_id === meId;
            const parsed = parseBody(message.body);
            const mediaItems = extractMediaForMessage(message);
            const prev = index > 0 ? messages[index - 1] : null;
            const showDate =
              !prev || dateKey(prev.created_at) !== dateKey(message.created_at);
            const senderName = displayName(message.user_id);
            const isEditing = editingId === message.id;

            const otherReadTimes = Object.entries(lastReadAtByUser).filter(
              ([uid]) => uid !== meId,
            );
            const readByOthers = otherReadTimes.some(
              ([, readAt]) => readAt >= message.created_at,
            );

            return (
              <div key={message.id}>
                {showDate ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      margin: '12px 0 18px',
                    }}
                  >
                    <div style={{ flex: 1, height: '1px', background: '#e6d5d9' }} />
                    <span
                      style={{
                        background: '#f3e4e8',
                        color: '#4f424c',
                        borderRadius: '999px',
                        padding: '4px 12px',
                        fontSize: '12px',
                        fontWeight: 500,
                        border: '1px solid #e2cdd3',
                      }}
                    >
                      {formatDatePill(message.created_at)}
                    </span>
                    <div style={{ flex: 1, height: '1px', background: '#e6d5d9' }} />
                  </div>
                ) : null}

                <div
                  id={`msg-${message.id}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isSelf ? 'flex-end' : 'flex-start',
                    gap: '4px',
                    borderRadius: '16px',
                    padding: highlightId === message.id ? '6px' : '0',
                    background:
                      highlightId === message.id ? '#fbe9eb' : 'transparent',
                  }}
                >
                  {!isSelf ? (
                    <span
                      className="message-sender"
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#6b5e68',
                        marginLeft: '4px',
                      }}
                    >
                      {senderName}
                    </span>
                  ) : null}

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexDirection: isSelf ? 'row-reverse' : 'row',
                      maxWidth: '85%',
                    }}
                  >
                    <div
                      data-message-self={isSelf ? 'true' : 'false'}
                      className={isSelf ? 'bubble-self' : 'bubble-other'}
                      style={{
                        background: isSelf ? '#f6dce2' : '#ffffff',
                        color: '#2f252c',
                        border: isSelf
                          ? '1px solid #e2bcc7'
                          : '1px solid #e6d5d9',
                        borderRadius: '18px',
                        padding: '10px 14px',
                        minWidth: '56px',
                      }}
                    >
                      {/* Reply preview */}
                      {parsed.meta.reply ? (
                        <div
                          style={{
                            background: '#faf4ec',
                            borderLeft: '3px solid #c96f82',
                            borderRadius: '8px',
                            padding: '6px 10px',
                            marginBottom: '8px',
                            fontSize: '12px',
                            color: '#4f424c',
                          }}
                        >
                          <strong>{parsed.meta.reply.author}</strong>
                          <div
                            style={{
                              color: '#6b5e68',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '240px',
                            }}
                          >
                            {parsed.meta.reply.text}
                          </div>
                        </div>
                      ) : null}

                      {/* Media items (new or legacy) */}
                      {mediaItems.length > 0 ? (
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            marginBottom: parsed.text ? '8px' : '0',
                          }}
                        >
                          {mediaItems.map((item, i) => (
                            <div key={`${item.path}-${i}`}>
                              {renderMediaItem(item)}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {/* Text or Edit */}
                      {isEditing ? (
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px',
                          }}
                        >
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            rows={2}
                            style={{
                              width: '240px',
                              borderRadius: '10px',
                              border: '1px solid #d8c1c8',
                              padding: '6px 8px',
                              fontSize: '14px',
                              color: '#2f252c',
                              background: '#ffffff',
                            }}
                          />
                          <div
                            style={{
                              display: 'flex',
                              gap: '6px',
                              justifyContent: 'flex-end',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditText('');
                              }}
                              style={{
                                border: 'none',
                                background: '#efe3d2',
                                borderRadius: '999px',
                                padding: '4px 10px',
                                fontSize: '12px',
                                cursor: 'pointer',
                              }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveEdit(message)}
                              style={{
                                border: 'none',
                                background: '#c96f82',
                                color: '#ffffff',
                                borderRadius: '999px',
                                padding: '4px 10px',
                                fontSize: '12px',
                                cursor: 'pointer',
                              }}
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : parsed.text ? (
                        <div
                          style={{
                            fontSize: '15px',
                            lineHeight: 1.5,
                            color: '#2f252c',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                          }}
                        >
                          {parsed.text}
                        </div>
                      ) : null}

                      {message.edited_at &&
                      message.edited_at !== message.created_at &&
                      !isEditing ? (
                        <span
                          style={{
                            fontSize: '10px',
                            color: '#6b5e68',
                            marginLeft: '6px',
                          }}
                        >
                          edited
                        </span>
                      ) : null}
                    </div>

                    {/* Action icons */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        color: '#6b5e68',
                      }}
                    >
                      <button
                        type="button"
                        title="React"
                        onClick={() =>
                          setReactionPickerFor(
                            reactionPickerFor === message.id ? null : message.id,
                          )
                        }
                        style={{
                          border: 'none',
                          background: '#ffffff',
                          borderRadius: '999px',
                          padding: '5px',
                          cursor: 'pointer',
                          color: '#6b5e68',
                        }}
                      >
                        <Smile size={14} />
                      </button>

                      <button
                        type="button"
                        title="Reply"
                        onClick={() => {
                          setReplyingTo(message);
                          textareaRef.current?.focus();
                        }}
                        style={{
                          border: 'none',
                          background: '#ffffff',
                          borderRadius: '999px',
                          padding: '5px',
                          cursor: 'pointer',
                          color: '#6b5e68',
                        }}
                      >
                        <Reply size={14} />
                      </button>

                      {isSelf ? (
                        <>
                          <button
                            type="button"
                            title="Edit"
                            onClick={() => {
                              setEditingId(message.id);
                              setEditText(parsed.text);
                            }}
                            style={{
                              border: 'none',
                              background: '#ffffff',
                              borderRadius: '999px',
                              padding: '5px',
                              cursor: 'pointer',
                              color: '#6b5e68',
                            }}
                          >
                            <Pencil size={14} />
                          </button>

                          <button
                            type="button"
                            title="Delete"
                            onClick={() => void handleDelete(message)}
                            style={{
                              border: 'none',
                              background: '#ffffff',
                              borderRadius: '999px',
                              padding: '5px',
                              cursor: 'pointer',
                              color: '#b83b4a',
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {/* Reactions */}
                  {parsed.meta.reactions &&
                  Object.keys(parsed.meta.reactions).length > 0 ? (
                    <div style={{ display: 'flex', gap: '4px', marginTop: '2px' }}>
                      {Object.entries(parsed.meta.reactions).map(
                        ([emoji, users]) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void toggleReaction(message, emoji)}
                            style={{
                              border: '1px solid #e6d5d9',
                              background: '#faf4ec',
                              borderRadius: '999px',
                              padding: '2px 8px',
                              fontSize: '12px',
                              color: '#4f424c',
                              cursor: 'pointer',
                            }}
                          >
                            {emoji} {users.length}
                          </button>
                        ),
                      )}
                    </div>
                  ) : null}

                  {/* Reaction picker */}
                  {reactionPickerFor === message.id ? (
                    <div
                      style={{
                        display: 'flex',
                        gap: '6px',
                        background: '#ffffff',
                        border: '1px solid #e6d5d9',
                        borderRadius: '999px',
                        padding: '4px 8px',
                        boxShadow: '0 2px 8px rgba(58,48,56,0.08)',
                      }}
                    >
                      {REACTION_OPTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => void toggleReaction(message, emoji)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            fontSize: '16px',
                            cursor: 'pointer',
                            padding: '2px',
                          }}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {/* Timestamp + read status */}
                  <div
                    className="message-meta"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      color: '#6b5e68',
                      marginTop: '2px',
                    }}
                  >
                    <span>{formatTime(message.created_at)}</span>
                    {isSelf ? (
                      readByOthers ? (
                        <CheckCheck size={13} color="#c96f82" aria-label="Read" />
                      ) : (
                        <Check size={13} color="#6b5e68" aria-label="Sent" />
                      )
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })
        )}

        <div ref={bottomRef} />
      </div>

      {/* New messages pill */}
      {newBelow > 0 ? (
        <div style={{ textAlign: 'center', padding: '6px' }}>
          <button
            type="button"
            onClick={jumpToBottom}
            style={{
              border: 'none',
              background: '#c96f82',
              color: '#ffffff',
              borderRadius: '999px',
              padding: '6px 14px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {newBelow} new {newBelow === 1 ? 'message' : 'messages'}
          </button>
        </div>
      ) : null}

      {/* Error banner */}
      {error ? (
        <div
          role="alert"
          style={{
            margin: '0 20px 8px',
            background: '#fbe9eb',
            border: '1px solid #efc6cb',
            color: '#9f2d3c',
            borderRadius: '12px',
            padding: '8px 12px',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            style={{
              border: 'none',
              background: 'transparent',
              color: '#9f2d3c',
              cursor: 'pointer',
            }}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      {/* Typing indicator */}
      {typingNames.length > 0 ? (
        <div style={{ padding: '0 24px 6px', fontSize: '12px', color: '#6b5e68' }}>
          {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…
        </div>
      ) : null}

      {/* Reply preview */}
      {replyingTo ? (
        <div
          style={{
            margin: '0 20px 8px',
            background: '#faf4ec',
            border: '1px solid #e6d5d9',
            borderLeft: '3px solid #c96f82',
            borderRadius: '12px',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#4f424c' }}>
              Replying to {displayName(replyingTo.user_id)}
            </div>
            <div
              style={{
                fontSize: '12px',
                color: '#6b5e68',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {parseBody(replyingTo.body).text || '[media]'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            style={{
              border: 'none',
              background: 'transparent',
              color: '#6b5e68',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>
      ) : null}

      {/* Composer */}
      <form
        data-composer
        onSubmit={handleSubmit}
        className="composer"
        style={{
          margin: '0 20px 10px',
          padding: '10px 12px',
          background: '#ffffff',
          border: '1px solid #d8c1c8',
          borderRadius: '24px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />

        <button
          type="button"
          title="Attach photo or video"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          style={{
            border: 'none',
            background: '#faf4ec',
            color: '#5a4d57',
            borderRadius: '999px',
            width: '36px',
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          {uploading ? (
            <Loader2 size={17} className="animate-spin" />
          ) : (
            <ImagePlus size={17} />
          )}
        </button>

        <textarea
          ref={textareaRef}
          value={text}
          onChange={handleTextChange}
          onKeyDown={handleKeyDown}
          placeholder="Write something nice..."
          rows={1}
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            resize: 'none',
            background: 'transparent',
            color: '#2f252c',
            fontSize: '15px',
            lineHeight: '1.4',
            maxHeight: '96px',
            padding: '6px 4px',
            fontFamily: 'inherit',
          }}
        />

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            title="Emoji"
            onClick={() => setShowEmoji((s) => !s)}
            style={{
              border: 'none',
              background: '#faf4ec',
              color: '#5a4d57',
              borderRadius: '999px',
              width: '36px',
              height: '36px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Smile size={17} />
          </button>

          {showEmoji ? (
            <div
              style={{
                position: 'absolute',
                bottom: '44px',
                right: 0,
                background: '#ffffff',
                border: '1px solid #e6d5d9',
                borderRadius: '14px',
                padding: '8px',
                display: 'flex',
                gap: '6px',
                boxShadow: '0 4px 14px rgba(58,48,56,0.12)',
                zIndex: 20,
              }}
            >
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setText((t) => `${t}${emoji}`);
                    setShowEmoji(false);
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    fontSize: '18px',
                    cursor: 'pointer',
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          title={recording ? 'Stop recording' : 'Record voice message'}
          onClick={recording ? stopRecording : () => void startRecording()}
          style={{
            border: 'none',
            background: recording ? '#fbe9eb' : '#faf4ec',
            color: recording ? '#b83b4a' : '#5a4d57',
            borderRadius: '999px',
            width: '36px',
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          {recording ? <Square size={15} /> : <Mic size={17} />}
        </button>

        <button
          type="submit"
          className="send-button"
          aria-label="Send"
          disabled={sending || !text.trim()}
          style={{
            border: 'none',
            background: sending || !text.trim() ? '#e7c7cf' : '#c96f82',
            color: '#ffffff',
            borderRadius: '999px',
            width: '38px',
            height: '38px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: sending || !text.trim() ? 'default' : 'pointer',
          }}
        >
          {sending ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Send size={16} />
          )}
        </button>
      </form>

      <div
        style={{
          padding: '0 24px 10px',
          fontSize: '12px',
          color: '#6b5e68',
          textAlign: 'center',
        }}
      >
        {recording
          ? `Recording voice note… ${recordSeconds}s — tap stop to send`
          : 'Enter to send · Shift + Enter for a new line · Attach photos or videos with the image button'}
      </div>
    </div>
  );
}

export const Chat = ChatPage;
export default ChatPage;