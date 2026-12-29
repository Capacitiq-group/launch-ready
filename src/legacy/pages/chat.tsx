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
  Download,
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
  client_ref?: string | null;
  created_at: string;
  updated_at?: string | null;
  deleted_at?: string | null;
};

type RealtimePayload = {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: Partial<Message>;
  old: Partial<Message>;
};

type MessageMeta = {
  reply?: { id: string; author: string; text: string };
  reactions?: Record<string, string[]>;
  media?: {
    path: string;
    kind: 'image' | 'video' | 'audio';
    name: string;
    mime: string;
    duration?: number;
  };
};

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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
  return { meta: {}, text: raw };
}

function serializeBody(meta: MessageMeta, text: string): string {
  const clean: MessageMeta = {};
  if (meta.reply) clean.reply = meta.reply;
  if (meta.reactions && Object.keys(meta.reactions).length > 0) {
    clean.reactions = meta.reactions;
  }
  if (meta.media) clean.media = meta.media;

  if (!clean.reply && !clean.reactions && !clean.media) {
    return text;
  }
  return `[[META]]${JSON.stringify(clean)}\n${text}`;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

function formatDatePill(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMsg = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfMsg) / 86400000);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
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

const QUICK_EMOJIS = ['❤️', '😂', '🥺', '👍', '🔥', '✨', '🌸', '🤍'];
const REACTION_OPTIONS = ['❤️', '😂', '🥺', '👍', '🔥', '✨'];

export function ChatPage() {
  const [meId, setMeId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<Message | null>(null);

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

  const me = useMemo(
    () => members.find((m) => m.user_id === meId) ?? null,
    [members, meId],
  );

  const memberById = useMemo(() => {
    const map: Record<string, Member> = {};
    for (const m of members) map[m.user_id] = m;
    return map;
  }, [members]);

  const displayName = useCallback(
    (userId: string) => memberById[userId]?.display_name ?? 'Member',
    [memberById],
  );

  // Initial auth + profile + members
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

      if (membersError) {
        setError(membersError.message);
      } else {
        setMembers((memberRows ?? []) as Member[]);
      }

      await loadInitialMessages();
    }

    boot();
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

  // Scroll to ?message=<id> if present
  useEffect(() => {
    if (loading || messages.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('message');
    if (!targetId) return;

    const found = messages.some((m) => m.id === targetId);
    if (found) {
      setHighlightId(targetId);
      const el = document.getElementById(`msg-${targetId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const timer = window.setTimeout(() => setHighlightId(null), 3500);
      return () => window.clearTimeout(timer);
    }
  }, [loading, messages]);

  // Realtime messages + presence/typing
  useEffect(() => {
    if (!meId) return;

    const apply = (payload: RealtimePayload) => {
      if (payload.eventType === 'INSERT') {
        const row = payload.new as Message;
        if (!row?.id) return;

        setPending((p) => (p && p.client_ref === row.client_ref ? null : p));

        setMessages((current) => {
          const withoutSameId = current.filter((m) => m.id !== row.id);
          const withoutTemp = withoutClientRef(withoutSameId, row.client_ref);
          return [...withoutTemp, row].sort((a, b) =>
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
          Array<{ user_id?: string; display_name?: string; typing?: boolean; last_read_at?: string }>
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
            if (entry.last_read_at) {
              reads[entry.user_id] = entry.last_read_at;
            }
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

  // Mark read / update presence when viewing messages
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

  // Resolve signed URLs for media paths
  useEffect(() => {
    let cancelled = false;

    async function resolveUrls() {
      const pathsToResolve: string[] = [];

      for (const msg of messages) {
        const { meta } = parseBody(msg.body);
        const path = meta.media?.path;
        if (path && !signedUrls[path] && !pathsToResolve.includes(path)) {
          pathsToResolve.push(path);
        }
      }

      if (pathsToResolve.length === 0) return;

      for (const path of pathsToResolve) {
        const { data } = await supabase.storage
          .from('media')
          .createSignedUrl(path, 60 * 60 * 24);

        if (!cancelled && data?.signedUrl) {
          setSignedUrls((prev) => ({ ...prev, [path]: data.signedUrl }));
        }
      }
    }

    void resolveUrls();
    return () => {
      cancelled = true;
    };
  }, [messages, signedUrls]);

  function withoutClientRef(list: Message[], ref?: string | null): Message[] {
    if (!ref) return list;
    return list.filter((m) => m.client_ref !== ref);
  }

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

  async function pushMessageToServer(cleanBody: string, clientRef: string) {
    if (!meId) return;

    const optimistic: Message = {
      id: `temp-${clientRef}`,
      user_id: meId,
      body: cleanBody,
      client_ref: clientRef,
      created_at: new Date().toISOString(),
    };

    setPending(optimistic);
    setMessages((current) => [...withoutClientRef(current, clientRef), optimistic]);

    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    });

    const { data: inserted, error: insertError } = await supabase
      .from('messages')
      .insert({
        user_id: meId,
        body: cleanBody,
        client_ref: clientRef,
      })
      .select()
      .single();

    if (insertError) {
      setMessages((current) => withoutClientRef(current, clientRef));
      setPending(null);
      throw insertError;
    }

    const row = inserted as Message;
    setPending(null);
    setMessages((current) => {
      const withoutSame = current.filter(
        (m) => m.id !== row.id && m.client_ref !== row.client_ref,
      );
      return [...withoutSame, row].sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      );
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
      const clientRef = makeId();
      const meta: MessageMeta = {};

      if (replyingTo) {
        const parsedReply = parseBody(replyingTo.body);
        meta.reply = {
          id: replyingTo.id,
          author: displayName(replyingTo.user_id),
          text:
            parsedReply.meta.media
              ? `[${parsedReply.meta.media.kind}]`
              : parsedReply.text.slice(0, 120),
        };
      }

      const cleanBody = serializeBody(meta, trimmed);
      await pushMessageToServer(cleanBody, clientRef);

      setText('');
      setReplyingTo(null);
      setShowEmoji(false);
      broadcastTyping(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message.');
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
      last_read_at: messages[messages.length - 1]?.created_at ?? new Date().toISOString(),
    });
  }

  function handleTextChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setText(event.target.value);
    broadcastTyping(true);

    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = window.setTimeout(() => {
      broadcastTyping(false);
    }, 1800);
  }

  async function handleDelete(message: Message) {
    if (!meId || message.user_id !== meId) return;

    const confirmed = window.confirm('Delete this message?');
    if (!confirmed) return;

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

    setMessages((current) =>
      current.map((m) =>
        m.id === message.id
          ? { ...m, body: newBody, updated_at: new Date().toISOString() }
          : m,
      ),
    );
    setEditingId(null);
    setEditText('');

    const { error: updateError } = await supabase
      .from('messages')
      .update({ body: newBody, updated_at: new Date().toISOString() })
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

    if (current.has(meId)) {
      current.delete(meId);
    } else {
      current.add(meId);
    }

    if (current.size === 0) {
      delete reactions[emoji];
    } else {
      reactions[emoji] = Array.from(current);
    }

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
    kind: 'image' | 'video' | 'audio',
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

      if (uploadError) {
        throw new Error(uploadError.message);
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

      const clientRef = makeId();
      const cleanBody = serializeBody(meta, text.trim());
      await pus
