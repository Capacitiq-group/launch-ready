// The shared real-time conversation. One room for the three members.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useSearchParams } from '@/legacy/router-compat';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import EmojiPicker, { Theme } from 'emoji-picker-react';
import { Check, CheckCheck, Clock, CornerUpLeft, ImagePlus, Pencil, Send, SmilePlus, Trash2, X, Image as ImageIcon, Film, ChevronDown, Loader2, Reply } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { useData } from '../lib/data';
import { invalidate } from '../lib/invalidate';
import { useSignedUrls } from '../lib/signed-urls';
import { storeMedia, UploadError } from '../lib/upload';
import { Button, ConfirmDialog, ErrorBanner, Avatar, AvatarStack } from '../components/ui';
import { Lightbox, isAllowedFile } from '../components/media';
import type { MediaItem, Message } from '../lib/types';
import { MAX_MESSAGE_LENGTH } from '../lib/types';
import { cx, dayLabel, errorMessage, snippet, timeLabel, uid } from '../lib/utils';

const PAGE_SIZE = 50;
const QUICK_REACTIONS = ['❤️', '😂', '🥰', '👍', '🔥', '😢'];

type Attachment = { id: string; file: File; previewUrl: string; caption: string; status: 'waiting' | 'uploading' | 'done' | 'error'; progress: number; error?: string; mediaId?: string };
type PendingMessage = { client_ref: string; body: string; reply_to_id: string | null; attachments: Attachment[] };
type RealtimeMessage = RealtimePostgresChangesPayload<Message>;

function readAtFor(readStates: { user_id: string; last_read_at: string }[], userId: string): string | null {
  return readStates.find((r) => r.user_id === userId)?.last_read_at ?? null;
}

export function ChatPage() {
  const { me, members, memberById, reactionsByMessage, mediaById, mediaIdsByMessage, readStates } = useData();
  const [searchParams] = useSearchParams();
  const highlightId = searchParams.get('message');

  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(0);

  const [composer, setComposer] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [pending, setPending] = useState<PendingMessage | null>(null);
  const [sending, setSending] = useState(false);
  // Set at once, before React re-renders: two clicks in the same instant must not both send.
  const sendingRef = useRef(false);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Message | null>(null);
  const [lightbox, setLightbox] = useState<{ items: MediaItem[]; index: number } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef<string | null>(null);
  const lastMarkedRef = useRef<string | null>(null);
  const initialReadAt = useRef<string | null | undefined>(undefined);
  const meId = me?.user_id;

  const messageById = useMemo(() => Object.fromEntries(messages.map((m) => [m.id, m])), [messages]);
  const readAt = meId ? readAtFor(readStates, meId) : null;
  if (initialReadAt.current === undefined) initialReadAt.current = readAt;

  /* ------------------------------------------------------------- loading */

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let list: Message[];
      let more = false;
      if (highlightId) {
        const { data: target } = await supabase.from('messages').select('*').eq('id', highlightId).maybeSingle();
        if (target) {
          const [before, after] = await Promise.all([
            supabase.from('messages').select('*').lt('created_at', target.created_at).order('created_at', { ascending: false }).limit(21),
            supabase.from('messages').select('*').gte('created_at', target.created_at).order('created_at', { ascending: true }).limit(PAGE_SIZE),
          ]);
          const beforeRows = (before.data ?? []) as Message[];
          more = beforeRows.length > 20;
          const merged = new Map<string, Message>();
          for (const m of beforeRows.slice(0, 20)) merged.set(m.id, m);
          for (const m of (after.data ?? []) as Message[]) merged.set(m.id, m);
          list = Array.from(merged.values()).sort((a, b) => a.created_at.localeCompare(b.created_at));
        } else {
          const { data } = await supabase
            .from('messages')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(PAGE_SIZE + 1);
          const rows = (data ?? []) as Message[];
          more = rows.length > PAGE_SIZE;
          list = rows.slice(0, PAGE_SIZE).reverse();
        }
      } else {
        const { data, error: err } = await supabase.from('messages').select('*').order('created_at', { ascending: false }).limit(PAGE_SIZE + 1);
        if (err) throw err;
        const rows = (data ?? []) as Message[];
        more = rows.length > PAGE_SIZE;
        list = rows.slice(0, PAGE_SIZE).reverse();
      }
      setMessages(list);
      setHasMore(more);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the conversation.'));
    } finally {
      setLoading(false);
    }
  }, [highlightId]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Scroll to the highlighted message or to the newest one after the first paint.
  useEffect(() => {
    if (loading) return;
    const el = scrollRef.current;
    if (!el) return;
    if (highlightId) {
      const target = el.querySelector<HTMLElement>(`[data-message-id="${highlightId}"]`);
      if (target) {
        target.scrollIntoView({ block: 'center' });
        target.classList.add('ring-2', 'ring-rose/50');
        return;
      }
    }
    el.scrollTop = el.scrollHeight;
    setAtBottom(true);
  }, [loading, highlightId]);

  /* ----------------------------------------------------------- realtime */

  useEffect(() => {
    if (!meId) return;
    const apply = (payload: RealtimeMessage) => {
      if (payload.eventType === 'INSERT') {
        const row = payload.new as Message;
        setPending((p) => (p && p.client_ref === row.client_ref ? null : p));
        setMessages((current) => (current.some((m) => m.id === row.id) ? current : [...current, row].sort((a, b) => a.created_at.localeCompare(b.created_at))));
        if (row.user_id !== meId && !atBottomRef.current) setNewBelow((n) => n + 1);
      } else if (payload.eventType === 'UPDATE') {
        const row = payload.new as Message;
        setMessages((current) => current.map((m) => (m.id === row.id ? row : m)));
      } else if (payload.eventType === 'DELETE') {
        const old = payload.old as { id?: string };
        if (old?.id) setMessages((current) => current.filter((m) => m.id !== old.id));
      }
    };
    const channel = supabase
      .channel(`chat:${meId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, apply)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [meId]);

  const atBottomRef = useRef(true);
  atBottomRef.current = atBottom;

  /* -------------------------------------------------------- scrolling */

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    setAtBottom(nearBottom);
    if (nearBottom) setNewBelow(0);
    if (el.scrollTop < 80 && !loadingOlder && hasMore) void loadOlder();
  };

  const loadOlder = async () => {
    const oldest = messages[0];
    if (!oldest) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const previousHeight = el?.scrollHeight ?? 0;
    try {
      const { data, error: err } = await supabase.from('messages').select('*').lt('created_at', oldest.created_at).order('created_at', { ascending: false }).limit(PAGE_SIZE + 1);
      if (err) throw err;
      const rows = (data ?? []) as Message[];
      const older = rows.slice(0, PAGE_SIZE).reverse();
      setMessages((current) => {
        const existing = new Set(current.map((m) => m.id));
        return [...older.filter((m) => !existing.has(m.id)), ...current];
      });
      setHasMore(rows.length > PAGE_SIZE);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - previousHeight;
      });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not load older messages.'));
    } finally {
      setLoadingOlder(false);
    }
  };

  const scrollToBottom = (smooth = true) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };

  // Keep the view pinned to the bottom while new messages stream in.
  useEffect(() => {
    if (atBottom && messages.length) {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, atBottom]);

  // Read receipts: everything up to the newest message is seen once the newest
  // message is actually on screen and the tab is visible.
  const newest = messages[messages.length - 1];
  useEffect(() => {
    if (!meId || !newest || !atBottom || document.visibilityState !== 'visible') return;
    if (lastMarkedRef.current === newest.id) return;
    if (newest.user_id === meId && lastMarkedRef.current) return;
    lastMarkedRef.current = newest.id;
    void supabase.rpc('mark_read', { p_message_id: newest.id }).then(
      ({ error }) => {
        if (!error) void invalidate('member_read_state');
      },
      () => undefined,
    );
  }, [newest, atBottom, meId]);

  /* ------------------------------------------------------------ sending */

  const addAttachments = (files: FileList | File[]) => {
    const next: Attachment[] = [];
    for (const file of Array.from(files)) {
      const problem = isAllowedFile(file);
      if (problem) {
        toast.error(`${file.name}: ${problem}`);
        continue;
      }
      next.push({ id: uid(), file, previewUrl: URL.createObjectURL(file), caption: '', status: 'waiting', progress: 0 });
    }
    if (next.length) setAttachments((current) => [...current, ...next]);
  };

  const send = async () => {
    const body = composer.trim();
    if ((!body && !attachments.length) || sending || sendingRef.current || !meId) return;
    if (!draftRef.current) draftRef.current = uid();
    const clientRef = draftRef.current;
    const reply = replyTo?.id ?? null;
    sendingRef.current = true;
    setSending(true);
    setPending({ client_ref: clientRef, body, reply_to_id: reply, attachments });
    try {
      const mediaIds: string[] = [];
      for (const att of attachments) {
        if (att.mediaId) {
          mediaIds.push(att.mediaId);
          continue;
        }
        setAttachments((current) => current.map((a) => (a.id === att.id ? { ...a, status: 'uploading' } : a)));
        try {
          const item = await storeMedia({ file: att.file, context: 'chat', caption: att.caption, onProgress: (p) => setAttachments((current) => current.map((a) => (a.id === att.id ? { ...a, progress: p } : a))) });
          mediaIds.push(item.id);
          setAttachments((current) => current.map((a) => (a.id === att.id ? { ...a, status: 'done', progress: 1, mediaId: item.id } : a)));
        } catch (err) {
          setAttachments((current) => current.map((a) => (a.id === att.id ? { ...a, status: 'error', error: err instanceof UploadError ? err.message : errorMessage(err) } : a)));
          throw err;
        }
      }
      const { data, error } = await supabase.rpc('post_message', { p_client_ref: clientRef, p_body: body, p_reply_to_id: reply, p_media_ids: mediaIds });
      if (error) throw error;
      draftRef.current = null;
      setComposer('');
      setReplyTo(null);
      for (const att of attachments) URL.revokeObjectURL(att.previewUrl);
      setAttachments([]);
      setPending(null);
      if (data) setMessages((current) => (current.some((m) => m.id === (data as Message).id) ? current : [...current, data as Message]));
      if (mediaIds.length) void invalidate('media_items', 'message_media');
      setAtBottom(true);
      requestAnimationFrame(() => scrollToBottom(false));
    } catch (err) {
      setPending(null);
      toast.error(errorMessage(err, 'Your message could not be sent. It is still in the box — try again.'));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const body = composer.trim();
    if (!body || body === editing.body) {
      setEditing(null);
      setComposer('');
      return;
    }
    try {
      const { error } = await supabase.from('messages').update({ body }).eq('id', editing.id).eq('user_id', meId ?? '');
      if (error) throw error;
      setMessages((current) => current.map((m) => (m.id === editing.id ? { ...m, body } : m)));
      toast.success('Message updated.');
      setEditing(null);
      setComposer('');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not edit the message.'));
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    try {
      const { data, error } = await supabase.rpc('delete_message', { p_message_id: confirmDelete.id });
      if (error) throw error;
      const paths = ((data ?? []) as { storage_path: string | null; thumbnail_path: string | null }[]).flatMap((r) => [r.storage_path, r.thumbnail_path]).filter(Boolean) as string[];
      if (paths.length) await supabase.storage.from('media').remove(paths);
      if (paths.length) void invalidate('media_items', 'message_media', 'album_media', 'albums');
      setMessages((current) => current.map((m) => (m.id === confirmDelete.id ? { ...m, body: '', deleted_at: new Date().toISOString() } : m)));
      toast.success('Message deleted.');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not delete the message.'));
    } finally {
      setConfirmDelete(null);
    }
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!meId) return;
    setPickerFor(null);
    const mine = (reactionsByMessage[messageId] ?? []).some((r) => r.user_id === meId && r.emoji === emoji);
    try {
      const result = mine
        ? await supabase.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', meId).eq('emoji', emoji)
        : await supabase.from('message_reactions').insert({ message_id: messageId, user_id: meId, emoji });
      if (result.error) throw result.error;
      await invalidate('message_reactions');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not add the reaction.'));
    }
  };

  /* ----------------------------------------------------------- composer */

  const onComposerChange = (value: string) => {
    setComposer(value.slice(0, MAX_MESSAGE_LENGTH));
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      e.preventDefault();
      if (editing) void saveEdit();
      else void send();
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (editing) void saveEdit();
    else void send();
  };

  /* ---------------------------------------------------------- derived */

  const thumbPaths = useMemo(() => {
    const set = new Set<string>();
    for (const m of messages) for (const id of mediaIdsByMessage[m.id] ?? []) {
      const item = mediaById[id];
      if (item) set.add(item.thumbnail_path ?? item.storage_path);
    }
    return Array.from(set);
  }, [messages, mediaIdsByMessage, mediaById]);
  const thumbUrls = useSignedUrls(thumbPaths);

  const canSend = (composer.trim().length > 0 || attachments.some((a) => a.status !== 'error')) && !sending;
  const showNewPill = !atBottom && newBelow > 0;

  let unreadDividerShown = false;
  const initial = initialReadAt.current;

  return (
    <div className="-mb-28 -mx-4 -mt-5 flex h-[calc(100dvh-128px-env(safe-area-inset-bottom))] flex-col lg:-mb-12 lg:-mx-8 lg:-mt-8 lg:h-[calc(100dvh-64px)]">
      {/* Conversation header */}
      <div className="flex items-center justify-between gap-3 border-b border-pink/60 px-4 py-3 lg:px-8">
        <div className="flex items-center gap-3">
          <AvatarStack members={members} size={34} />
          <div>
            <p className="font-display text-[20px] font-semibold leading-tight text-ink">The three of us</p>
            <p className="text-[13px] text-muted">{members.length} of 3 members · everything here is shared</p>
          </div>
        </div>
        <span className="hidden text-[12px] font-semibold uppercase tracking-wide text-muted sm:block">Live</span>
      </div>

      {/* Messages */}
      <div ref={scrollRef} onScroll={onScroll} className="relative flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-4 lg:px-8" aria-live="polite">
        {loading ? (
          <div className="flex h-full items-center justify-center text-muted">
            <Loader2 className="h-6 w-6 animate-spin text-rose" />
          </div>
        ) : error ? (
          <div className="mx-auto mt-8 max-w-md">
            <ErrorBanner message={error} onRetry={() => void loadInitial()} />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-pink text-rose">
              <Reply className="h-7 w-7" />
            </div>
            <h2 className="font-display text-2xl font-semibold text-ink">Nothing here yet</h2>
            <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-muted">Say hello, share a photo or post a memory. Everything the three of you write shows up here instantly.</p>
          </div>
        ) : (
          <>
            {hasMore ? (
              <div className="flex justify-center py-2">
                <button onClick={() => void loadOlder()} disabled={loadingOlder} className="flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-[13px] font-semibold text-muted shadow-soft transition hover:text-ink disabled:opacity-50">
                  {loadingOlder ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronDown className="h-4 w-4" />} Load older messages
                </button>
              </div>
            ) : (
              <p className="py-3 text-center text-[12px] text-muted/70">The beginning of your conversation</p>
            )}
            {messages.map((m, i) => {
              const previous = messages[i - 1];
              const newDay = !previous || dayLabel(previous.created_at) !== dayLabel(m.created_at);
              const isFirstUnread = !unreadDividerShown && initial !== null && m.user_id !== meId && m.created_at > initial && !m.deleted_at;
              if (isFirstUnread) unreadDividerShown = true;
              return (
                <div key={m.id}>
                  {newDay ? <DaySeparator label={dayLabel(m.created_at)} /> : null}
                  {isFirstUnread ? <DaySeparator label="New messages" accent /> : null}
                  <MessageBubble
                    message={m}
                    sender={memberById[m.user_id]}
                    memberById={memberById}
                    meId={meId ?? ''}
                    otherCount={Math.max(0, members.length - 1)}
                    mine={m.user_id === meId}
                    grouped={Boolean(previous && previous.user_id === m.user_id && !newDay && new Date(previous.created_at).getTime() > new Date(m.created_at).getTime() - 5 * 60 * 1000)}
                    parent={m.reply_to_id ? messageById[m.reply_to_id] : undefined}
                    reactions={reactionsByMessage[m.id] ?? []}
                    thumbUrls={thumbUrls}
                    mediaIds={mediaIdsByMessage[m.id] ?? []}
                    mediaById={mediaById}
                    readers={members.filter((mm) => mm.user_id !== meId && (readAtFor(readStates, mm.user_id) ?? '') >= m.created_at)}
                    highlight={m.id === highlightId}
                    pickerOpen={pickerFor === m.id}
                    onOpenPicker={() => {
                      setPickerFor((current) => (current === m.id ? null : m.id));
                    }}
                    onReact={(emoji) => void toggleReaction(m.id, emoji)}
                    onReply={() => {
                      setReplyTo(m);
                      setEditing(null);
                      textareaRef.current?.focus();
                    }}
                    onEdit={() => {
                      setEditing(m);
                      setReplyTo(null);
                      onComposerChange(m.body);
                      textareaRef.current?.focus();
                    }}
                    onDelete={() => setConfirmDelete(m)}
                    onOpenMedia={(index) => {
                      const items = (mediaIdsByMessage[m.id] ?? []).map((id) => mediaById[id]).filter((x): x is MediaItem => Boolean(x));
                      setLightbox({ items, index });
                    }}
                    onClosePicker={() => setPickerFor(null)}
                  />
                </div>
              );
            })}
            {pending ? (
              <PendingBubble
                pending={pending}
                sender={me}
                parent={pending.reply_to_id ? messageById[pending.reply_to_id] : undefined}
                memberById={memberById}
              />
            ) : null}
          </>
        )}
        {showNewPill ? (
          <button onClick={() => scrollToBottom()} className="sticky bottom-2 left-1/2 z-10 mx-auto -translate-x-1/2 rounded-full bg-rose px-4 py-1.5 text-[13px] font-semibold text-white shadow-lift">
            {newBelow} new {newBelow === 1 ? 'message' : 'messages'} ↓
          </button>
        ) : null}
      </div>

      {/* Composer */}
      <form onSubmit={onSubmit} className="border-t border-pink/60 bg-white/85 px-4 pb-3 pt-3 backdrop-blur-md lg:px-8 lg:pb-[max(env(safe-area-inset-bottom),12px)]">
        {replyTo ? (
          <ComposerBanner
            label={`Replying to ${memberById[replyTo.user_id]?.display_name ?? 'someone'}`}
            text={replyTo.deleted_at ? 'Original message was deleted' : snippet(replyTo.body, 80) || 'Photo or video'}
            onCancel={() => setReplyTo(null)}
          />
        ) : null}
        {editing ? (
          <ComposerBanner label="Editing message" text={snippet(editing.body, 80)} onCancel={() => { setEditing(null); setComposer(''); }} />
        ) : null}
        {attachments.length ? (
          <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
            {attachments.map((att) => (
              <div key={att.id} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-pink/60">
                {att.file.type.startsWith('video/') ? <video src={att.previewUrl} muted playsInline className="h-full w-full object-cover" /> : <img src={att.previewUrl} alt="" className="h-full w-full object-cover" />}
                {att.status === 'uploading' ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-ink/60 text-[11px] font-bold text-white">{Math.round(att.progress * 100)}%</div>
                ) : null}
                {att.status === 'error' ? <div className="absolute inset-0 flex items-center justify-center bg-danger/80 text-[10px] font-bold text-white text-center px-1">Failed</div> : null}
                <button type="button" onClick={() => setAttachments((current) => current.filter((a) => a.id !== att.id))} className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-ink/70 text-white" aria-label="Remove attachment">
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.mov"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) addAttachments(e.target.files);
              e.target.value = '';
            }}
          />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={sending || Boolean(editing)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-pink hover:text-ink disabled:opacity-40" aria-label="Attach photos or videos">
            <ImagePlus className="h-5 w-5" />
          </button>
          <div className="relative min-w-0 flex-1">
            <textarea
              ref={textareaRef}
              value={composer}
              onChange={(e) => onComposerChange(e.target.value)}
              onKeyDown={onKey}
              rows={1}
              placeholder={editing ? 'Edit your message…' : 'Write something nice…'}
              aria-label="Message"
              className="block max-h-40 min-h-11 w-full resize-none rounded-[22px] border border-line bg-white px-4 py-2.5 text-[15px] leading-6 text-ink placeholder:text-muted/70 shadow-[0_1px_2px_rgba(64,55,64,0.04)] focus:border-rose/60 focus:outline-none focus:ring-4 focus:ring-rose/15"
            />
            {composer.length > MAX_MESSAGE_LENGTH - 200 ? <span className="absolute -top-5 right-2 text-[11px] text-muted">{composer.length}/{MAX_MESSAGE_LENGTH}</span> : null}
          </div>
          <div className="relative shrink-0">
            <button type="button" onClick={() => setShowPicker((v) => !v)} className="flex h-11 w-11 items-center justify-center rounded-full text-muted transition hover:bg-pink hover:text-ink" aria-label="Add an emoji" aria-expanded={showPicker}>
              <SmilePlus className="h-5 w-5" />
            </button>
            {showPicker ? (
              <div className="absolute bottom-12 right-0 z-20 overflow-hidden rounded-2xl shadow-lift">
                <EmojiPicker
                  theme={Theme.LIGHT}
                  width={320}
                  height={360}
                  searchPlaceHolder="Search emoji"
                  previewConfig={{ showPreview: false }}
                  onEmojiClick={(e) => onComposerChange(composer + e.emoji)}
                />
                <button type="button" className="sr-only" onClick={() => setShowPicker(false)}>
                  Close emoji picker
                </button>
              </div>
            ) : null}
          </div>
          {editing ? (
            <>
              <Button type="button" variant="ghost" size="icon" onClick={() => { setEditing(null); setComposer(''); }} aria-label="Cancel editing" className="rounded-full">
                <X className="h-4 w-4" />
              </Button>
              <Button type="submit" size="icon" className="rounded-full" loading={sending} disabled={!composer.trim()} aria-label="Save changes">
                <Check className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <Button type="submit" size="icon" className="rounded-full" loading={sending} disabled={!canSend} aria-label="Send message">
              <Send className="h-4 w-4 translate-x-px" />
            </Button>
          )}
        </div>
        <p className="mt-1.5 hidden text-[11px] text-muted/70 sm:block">Enter to send · Shift + Enter for a new line · Attach photos or videos with the paperclip</p>
      </form>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        title="Delete this message?"
        description="It will be removed for everyone. If it contains photos or videos that are not in an album, they are deleted too."
        confirmLabel="Delete"
        danger
        onConfirm={() => void remove()}
      />
      <Lightbox
        items={lightbox?.items ?? []}
        index={lightbox?.index ?? null}
        onClose={() => setLightbox(null)}
        onNavigate={(index) => setLightbox((current) => (current ? { ...current, index } : current))}
        onDeleted={() => undefined}
        canDelete={(item) => item.owner_id === meId}
      />
    </div>
  );
}

/* ------------------------------------------------------------ pieces */

function DaySeparator({ label, accent }: { label: string; accent?: boolean }) {
  return (
    <div className="my-4 flex items-center gap-3">
      <span className={cx('h-px flex-1', accent ? 'bg-rose/50' : 'bg-pink-deep')} />
      <span className={cx('rounded-full px-3 py-1 text-[12px] font-semibold', accent ? 'bg-rose text-white' : 'bg-pink text-muted')}>{label}</span>
      <span className={cx('h-px flex-1', accent ? 'bg-rose/50' : 'bg-pink-deep')} />
    </div>
  );
}

function ComposerBanner({ label, text, onCancel }: { label: string; text: string; onCancel: () => void }) {
  return (
    <div className="mb-2 flex items-center gap-3 rounded-2xl bg-lavender px-3 py-2 text-[13px]">
      <CornerUpLeft className="h-4 w-4 shrink-0 text-rose-ink" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-rose-ink">{label}</p>
        <p className="truncate text-muted">{text}</p>
      </div>
      <button type="button" onClick={onCancel} className="flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-white" aria-label="Cancel">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function PendingBubble({ pending, sender, parent, memberById }: { pending: PendingMessage; sender: { display_name: string; avatar_path: string | null; user_id: string } | null; parent?: Message | undefined; memberById: Record<string, { display_name: string }> }) {
  return (
    <div className="mb-3 flex justify-end">
      <div className="flex max-w-[85%] flex-col items-end lg:max-w-[70%]">
        {parent ? <ReplyQuote parent={parent} memberById={memberById} mine /> : null}
        <div className="rounded-[22px] rounded-br-md bg-rose/60 px-4 py-2.5 text-white">
          {pending.attachments.length ? (
            <div className="mb-1 flex flex-wrap gap-1.5">
              {pending.attachments.map((a) => (
                <div key={a.id} className="relative h-28 w-28 overflow-hidden rounded-xl bg-ink/20">
                  {a.file.type.startsWith('video/') ? <video src={a.previewUrl} muted playsInline className="h-full w-full object-cover" /> : <img src={a.previewUrl} alt="" className="h-full w-full object-cover" />}
                  {a.status === 'uploading' ? <span className="absolute inset-0 flex items-center justify-center bg-ink/60 text-xs font-bold">{Math.round(a.progress * 100)}%</span> : null}
                </div>
              ))}
            </div>
          ) : null}
          {pending.body ? <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{pending.body}</p> : null}
          <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-white/80">
            <Clock className="h-3 w-3" /> Sending…
          </p>
        </div>
        {sender ? <span className="sr-only">{sender.display_name}</span> : null}
      </div>
    </div>
  );
}

function ReplyQuote({ parent, memberById, mine }: { parent: Message; memberById: Record<string, { display_name: string }>; mine?: boolean }) {
  return (
    <div className={cx('mb-1 w-full rounded-xl border-l-4 px-3 py-1.5 text-[13px]', mine ? 'border-white/60 bg-white/20 text-white' : 'border-rose bg-pink/60 text-ink')}>
      <p className="font-semibold">{memberById[parent.user_id]?.display_name ?? 'Someone'}</p>
      <p className="truncate opacity-80">{parent.deleted_at ? 'Original message was deleted' : snippet(parent.body, 90) || 'Photo or video'}</p>
    </div>
  );
}

function MessageBubble(props: {
  message: Message;
  sender: { display_name: string; avatar_path: string | null; user_id: string } | undefined;
  memberById: Record<string, { display_name: string; avatar_path: string | null; user_id: string }>;
  meId: string;
  otherCount: number;
  mine: boolean;
  grouped: boolean;
  parent?: Message | undefined;
  reactions: { user_id: string; emoji: string }[];
  thumbUrls: Record<string, string>;
  mediaIds: string[];
  mediaById: Record<string, MediaItem>;
  readers: { display_name: string; avatar_path: string | null; user_id: string }[];
  highlight: boolean;
  pickerOpen: boolean;
  onOpenPicker: () => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenMedia: (index: number) => void;
  onClosePicker: () => void;
}) {
  const { message: m, sender, memberById, meId, otherCount, mine, grouped, parent, reactions, thumbUrls, mediaIds, mediaById, readers, highlight } = props;
  const groupedReactions = useMemo(() => {
    const map: Record<string, { count: number; mine: boolean }> = {};
    for (const r of reactions) {
      const reaction = map[r.emoji] ??= { count: 0, mine: false };
      reaction.count += 1;
      if (r.user_id === meId) reaction.mine = true;
    }
    return map;
  }, [reactions, meId]);
  const deleted = Boolean(m.deleted_at);
  const hasMedia = mediaIds.length > 0;

  return (
    <div data-message-id={m.id} className={cx('group relative mb-2 flex gap-2.5', mine ? 'justify-end' : 'justify-start', highlight && 'rounded-2xl', !grouped && 'mt-3')}>
      {!mine ? <div className="pt-1">{grouped ? <span className="block w-9" /> : <Avatar member={sender} size={36} />}</div> : null}
      <div className={cx('flex max-w-[85%] flex-col lg:max-w-[68%]', mine ? 'items-end' : 'items-start')}>
        {!mine && !grouped ? <p className="mb-1 px-1 text-[12px] font-semibold text-rose-ink">{sender?.display_name ?? 'Someone'}</p> : null}
        <div className="relative">
          <div className={cx('rounded-[22px] px-4 py-2.5 shadow-soft', mine ? 'rounded-br-md bg-rose text-white' : 'rounded-bl-md bg-white text-ink', highlight && 'ring-2 ring-rose/50')}>
            {parent ? <ReplyQuote parent={parent} memberById={memberById} mine={mine} /> : null}
            {hasMedia ? (
              <div className={cnMediaGrid(mediaIds.length)}>
                {mediaIds.map((id, index) => {
                  const item = mediaById[id];
                  if (!item) return null;
                  const url = thumbUrls[item.thumbnail_path ?? item.storage_path];
                  return (
                    <button key={id} type="button" onClick={() => props.onOpenMedia(index)} className={cx('relative overflow-hidden rounded-xl bg-pink/60', mediaIds.length === 1 ? 'aspect-square max-h-80 max-w-full' : 'aspect-square')}>
                      {url ? <img src={url} alt={item.caption || 'Photo'} loading="lazy" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-rose/60">{item.kind === 'video' ? <Film className="h-7 w-7" /> : <ImageIcon className="h-7 w-7" />}</div>}
                      {item.kind === 'video' ? (
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/85 text-rose-ink">
                            <svg className="ml-0.5 h-4 w-4 fill-current" viewBox="0 0 24 24">
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          </span>
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {deleted ? (
              <p className="text-[14px] italic opacity-70">This message was deleted</p>
            ) : m.body ? (
              <p className={cx('whitespace-pre-wrap break-words text-[15px] leading-relaxed', hasMedia && 'mt-1.5')}>{m.body}</p>
            ) : null}
          </div>
          {/* Hover actions */}
          {!deleted ? (
            <div
              className={cx(
                'absolute top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-full bg-white/95 p-0.5 shadow-card transition-opacity',
                mine ? '-left-24 lg:-left-28' : '-right-24 lg:-right-28',
                'opacity-0 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100',
              )}
            >
              <button onClick={() => props.onOpenPicker()} className={cx('flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-pink hover:text-ink', props.pickerOpen && 'bg-pink text-ink')} aria-label="Add reaction">
                <SmilePlus className="h-4 w-4" />
              </button>
              <button onClick={props.onReply} className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-pink hover:text-ink" aria-label="Reply">
                <CornerUpLeft className="h-4 w-4" />
              </button>
              {mine ? (
                <>
                  <button onClick={props.onEdit} className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-pink hover:text-ink" aria-label="Edit">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button onClick={props.onDelete} className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-danger/15 hover:text-danger" aria-label="Delete">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
          {props.pickerOpen ? (
            <div className={cx('absolute z-20 mt-2 rounded-2xl bg-white p-2 shadow-lift', mine ? 'right-0' : 'left-0')}>
              <div className="flex gap-1">
                {QUICK_REACTIONS.map((e) => (
                  <button key={e} onClick={() => props.onReact(e)} className="h-9 w-9 rounded-full text-lg transition hover:bg-pink" aria-label={`React ${e}`}>
                    {e}
                  </button>
                ))}
              </div>
              <button type="button" className="mt-1 w-full rounded-full py-1 text-[12px] font-semibold text-muted hover:text-ink" onClick={props.onClosePicker}>
                Close
              </button>
            </div>
          ) : null}
        </div>
        {/* Reactions */}
        {reactions.length ? (
          <div className={cx('mt-1 flex flex-wrap gap-1', mine ? 'justify-end' : 'justify-start')}>
            {Object.entries(groupedReactions).map(([emoji, info]) => (
              <button
                key={emoji}
                onClick={() => props.onReact(emoji)}
                className={cx('flex items-center gap-1 rounded-full border px-2 py-0.5 text-[13px] transition', info.mine ? 'border-rose bg-pink text-ink' : 'border-transparent bg-white text-ink shadow-soft hover:bg-pink/60')}
                aria-label={`${emoji} ${info.count}`}
              >
                <span>{emoji}</span>
                <span className="text-[12px] font-semibold">{info.count}</span>
              </button>
            ))}
          </div>
        ) : null}
        {/* Meta */}
        <div className={cx('mt-1 flex items-center gap-1.5 px-1 text-[11px] text-muted', mine ? 'justify-end' : 'justify-start')}>
          {mine ? (
            readers.length >= otherCount && otherCount > 0 ? (
              <span className="flex items-center gap-1 text-rose-ink" title={`Read by ${readers.map((r) => r.display_name).join(', ')}`}>
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Read</span>
              </span>
            ) : readers.length > 0 ? (
              <span className="flex items-center gap-1" title={`Seen by ${readers.map((r) => r.display_name).join(', ')}`}>
                <AvatarStack members={readers} size={14} />
              </span>
            ) : (
              <span className="flex items-center gap-1" title="Delivered">
                <Check className="h-3.5 w-3.5" />
              </span>
            )
          ) : null}
          <span>{timeLabel(m.created_at)}</span>
          {m.edited_at && !deleted ? <span className="italic">edited</span> : null}
        </div>
      </div>
    </div>
  );
}

function cnMediaGrid(count: number): string {
  if (count === 1) return 'grid max-w-[min(100%,320px)] grid-cols-1';
  if (count === 2) return 'grid max-w-[min(100%,360px)] grid-cols-2 gap-1.5';
  return 'grid max-w-[min(100%,420px)] grid-cols-2 gap-1.5';
}
