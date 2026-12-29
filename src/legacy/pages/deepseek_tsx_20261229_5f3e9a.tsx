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
      await pushMessageToServer(cleanBody, clientRef);

      setText('');
      setReplyingTo(null);
      broadcastTyping(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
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
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : typeof MediaRecorder !== 'undefined' &&
              MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const duration = recordSeconds;
        if (blob.size > 0) {
          const ext = blob.type.includes('mp4') ? 'm4a' : 'webm';
          void uploadAndSend(blob, `voice-${Date.now()}.${ext}`, 'audio', duration);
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
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      {/* Top Header */}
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
                    className="date-separator"
                    data-date-separator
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
                    transition: 'background 0.3s',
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
                    {/* Message bubble + content */}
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
                          className="reply-preview"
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

                      {/* Media */}
                      {parsed.meta.media ? (
                        <div style={{ marginBottom: parsed.text ? '8px' : '0' }}>
                          {(() => {
                            const media = parsed.meta.media!;
                            const url = signedUrls[media.path];

                            if (media.kind === 'image') {
                              return url ? (
                                <a href={url} target="_blank" rel="noreferrer">
                                  <img
                                    src={url}
                                    alt={media.name || 'Shared image'}
                                    style={{
                                      maxWidth: '260px',
                                      maxHeight: '260px',
                                      borderRadius: '12px',
                                      display: 'block',
                                      objectFit: 'cover',
                                    }}
                                  />
                                </a>
                              ) : (
                                <div style={{ fontSize: '12px', color: '#6b5e68' }}>
                                  Loading image…
                                </div>
                              );
                            }

                            if (media.kind === 'video') {
                              return url ? (
                                <video
                                  src={url}
                                  controls
                                  style={{
                                    maxWidth: '280px',
                                    borderRadius: '12px',
                                    display: 'block',
                                  }}
                                />
                              ) : (
                                <div style={{ fontSize: '12px', color: '#6b5e68' }}>
                                  Loading video…
                                </div>
                              );
                            }

                            if (media.kind === 'audio') {
                              return url ? (
                                <div style={{ minWidth: '220px' }}>
                                  <audio controls src={url} style={{ width: '100%' }} />
                                  {typeof media.duration === 'number' ? (
                                    <div style={{ fontSize: '11px', color: '#6b5e68', marginTop: '4px' }}>
                                      Voice note · {media.duration}s
                                    </div>
                                  ) : null}
                                </div>
                              ) : (
                                <div style={{ fontSize: '12px', color: '#6b5e68' }}>
                                  Loading voice note…
                                </div>
                              );
                            }

                            return null;
                          })()}
                        </div>
                      ) : null}

                      {/* Text or Edit */}
                      {isEditing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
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
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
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

                      {message.updated_at && message.updated_at !== message.created_at && !isEditing ? (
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
                          borderColor: '#e6d5d9',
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

                  {/* Reactions row */}
                  {parsed.meta.reactions && Object.keys(parsed.meta.reactions).length > 0 ? (
                    <div style={{ display: 'flex', gap: '4px', marginTop: '2px' }}>
                      {Object.entries(parsed.meta.reactions).map(([emoji, users]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => void toggleReaction(message, emoji)}
                          className="reaction-pill"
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
                      ))}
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

                  {/* Timestamp + read receipt */}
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
        <div
          style={{
            padding: '0 24px 6px',
            fontSize: '12px',
            color: '#6b5e68',
          }}
        >
          {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…
        </div>
      ) : null}

      {/* Reply preview above composer */}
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
          {uploading ? <Loader2 size={17} className="animate-spin" /> : <ImagePlus size={17} />}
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
          {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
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