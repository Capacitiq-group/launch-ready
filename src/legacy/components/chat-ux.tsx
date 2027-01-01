// Voice note player, swipe / long-press gestures and the preview shown before media is sent.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { X, FileText } from 'lucide-react';
import { PauseIcon, PlayIcon } from './icons';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function VoicePlayer({ src, seed, duration }: { src: string; seed: string; duration?: number }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(duration || 0);
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState('');
  // Bar heights come from the file name: a steady pattern, not the real sound levels.
  const bars = useMemo(() => {
    let h = 7;
    return Array.from({ length: 28 }, (_, i) => (h = (h * 31 + seed.charCodeAt(i % seed.length)) % 997) % 18 + 6);
  }, [seed]);
  const done = length ? Math.min(1, time / length) : 0;
  const readLength = () => {
    const d = audio.current?.duration;
    if (d && Number.isFinite(d)) setLength(d);
  };
  const [fixed, setFixed] = useState('');
  useEffect(() => () => { if (fixed) URL.revokeObjectURL(fixed); }, [fixed]);
  // When the browser rejects the link, download the file, label it by what is really inside and try again.
  const rescue = async () => {
    let detail = 'download blocked';
    try {
      const res = await fetch(src);
      detail = `download ${res.status}`;
      if (!res.ok) throw new Error();
      const bytes = await res.arrayBuffer();
      const head = String.fromCharCode(...new Uint8Array(bytes.slice(0, 12)));
      const type = head.slice(4, 8) === 'ftyp' ? 'audio/mp4' : head.startsWith('\x1aE\xdf\xa3') ? 'audio/webm' : head.startsWith('OggS') ? 'audio/ogg' : '';
      detail = `${type || res.headers.get('content-type') || 'unknown type'}, ${Math.ceil(bytes.byteLength / 1024)} KB`;
      const a = audio.current;
      if (!a || !type) throw new Error();
      const url = URL.createObjectURL(new Blob([bytes], { type }));
      setFixed(url);
      a.src = url;
      a.playbackRate = rate;
      await a.play();
      setFailed('');
    } catch (err) {
      if ((err as Error).name === 'NotAllowedError') setFailed(''); // ready: the next tap plays it
      else setFailed(detail);
    }
  };
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (!a.paused) return a.pause();
    document.querySelectorAll('audio').forEach((other) => other.pause());
    a.playbackRate = rate;
    setFailed('');
    void a.play().catch(() => void rescue());
  };
  return (
    <div className="ols-voice flex items-center gap-2" data-noswipe>
      <audio ref={audio} src={fixed || src} preload="metadata" onLoadedMetadata={readLength} onDurationChange={readLength}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setTime(0)}
        onError={() => setFailed(`media error ${audio.current?.error?.code ?? ''}`)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} />
      <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: '#a85670' }}>
        {playing ? <PauseIcon className="h-6 w-6" /> : <PlayIcon className="h-6 w-6" />}
      </button>
      <div className="min-w-0 flex-1">
        <div role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(time)} className="flex h-7 items-center justify-between"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            if (audio.current && length) audio.current.currentTime = ((e.clientX - box.left) / box.width) * length;
          }}>
          {bars.map((h, i) => (
            <span key={i} style={{ width: '3px', height: `${h}px`, borderRadius: '3px', background: i / bars.length < done ? '#a85670' : '#dcb4c0' }} />
          ))}
        </div>
        <div className="text-[11px]">{failed ? <a href={src} target="_blank" rel="noreferrer" className="underline">Can’t play ({failed}). Open file</a> : clock(playing || time ? time : length)}</div>
      </div>
      <button type="button" className="shrink-0 rounded-full bg-white/80 px-2 py-1 text-[11px] font-bold"
        onClick={() => {
          const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
          setRate(next);
          if (audio.current) audio.current.playbackRate = next;
        }}>{rate}×</button>
    </div>
  );
}

/** A message row: swipe right to reply, press and hold to show its actions. */
export function GestureRow({ onReply, className, style, children }: { onReply: () => void; className: string; style: CSSProperties; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const g = useRef({ x: 0, y: 0, dx: 0, timer: 0, held: false, off: false, still: false });

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!row.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => () => window.clearTimeout(g.current.timer), []);

  const slide = (px: number) => { if (row.current) row.current.style.transform = px ? `translateX(${px}px)` : ''; };
  const reset = () => { window.clearTimeout(g.current.timer); g.current.dx = 0; slide(0); };
  const start = (e: TouchEvent) => {
    const t = e.touches[0];
    const off = Boolean((e.target as Element).closest('textarea, .ols-actions, .ols-more'));
    const still = Boolean((e.target as Element).closest('[data-noswipe]')); // dragging the waveform is not a swipe
    g.current = { x: t.clientX, y: t.clientY, dx: 0, held: false, off, still, timer: 0 };
    if (!off) g.current.timer = window.setTimeout(() => { g.current.held = true; setOpen(true); navigator.vibrate?.(15); }, 450);
  };
  const move = (e: TouchEvent) => {
    if (g.current.off) return;
    const dx = e.touches[0].clientX - g.current.x;
    const dy = e.touches[0].clientY - g.current.y;
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    window.clearTimeout(g.current.timer);
    if (Math.abs(dy) > Math.abs(dx)) { g.current.off = true; return reset(); }
    if (g.current.still) return;
    g.current.dx = Math.max(0, Math.min(dx, 80));
    slide(g.current.dx);
  };
  return (
    <div ref={row} className={`${className} ols-gesture${open ? ' ols-open' : ''}`} style={style}
      onTouchStart={start} onTouchMove={move} onTouchCancel={reset}
      onTouchEnd={(e) => {
        if (g.current.held) e.preventDefault(); // stops the hold also opening a photo or link
        else if (g.current.dx > 55) onReply();
        reset();
      }}
      onContextMenu={(e) => { if (window.matchMedia('(hover: none)').matches) e.preventDefault(); }}
      onClick={(e) => { if ((e.target as Element).closest('.ols-actions')) setOpen(false); }}>
      {children}
      <button type="button" className="ols-more" aria-label="Message options" aria-expanded={open} onClick={() => setOpen((v) => !v)}>⋯</button>
    </div>
  );
}

export function SendPreview({ files, initial, busy, onCancel, onSend }: { files: File[]; initial: string; busy: boolean; onCancel: () => void; onSend: (caption: string) => void }) {
  const [caption, setCaption] = useState(initial);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const next = files.map((f) => URL.createObjectURL(f));
    setUrls(next);
    return () => next.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);
  return (
    <div role="dialog" aria-label="Preview before sending" className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <button type="button" onClick={onCancel} disabled={busy} aria-label="Cancel" className="m-3 self-start p-2"><X /></button>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 text-center">
        {files.map((f, i) => f.type.startsWith('image/') ? <img key={i} src={urls[i]} alt={f.name} className="mx-auto max-h-full max-w-full object-contain" />
          : f.type.startsWith('video/') ? <video key={i} src={urls[i]} controls playsInline className="mx-auto max-h-full max-w-full" />
          : <p key={i} className="py-8"><FileText className="mx-auto mb-2" />{f.name}</p>)}
      </div>
      <div className="flex gap-2 p-3">
        <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Add a caption" className="min-w-0 flex-1 rounded-full bg-white/15 px-4 py-3 text-base text-white" />
        <button type="button" disabled={busy} onClick={() => onSend(caption)} className="rounded-full px-5 font-semibold" style={{ background: '#a85670' }}>{busy ? 'Sending…' : 'Send'}</button>
      </div>
    </div>
  );
}
