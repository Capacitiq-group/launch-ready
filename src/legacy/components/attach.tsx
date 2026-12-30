// Paperclip menu, custom composer icons and location / contact / event cards.
import { useRef, useState, type ChangeEvent } from 'react';
import { STICKERS } from './icons';
import { User, CalendarDays } from 'lucide-react';

const BASE = 'https://res.cloudinary.com/dewvhnks3/image/upload/';
export const ICONS = {
  send: `${BASE}v1798609255/IMG-20261230-WA0004_1_bb6pss.jpg`,
  mic: `${BASE}v1798609255/IMG-20261230-WA0005_brjtpc.jpg`,
  gallery: `${BASE}v1798609255/IMG-20261230-WA0008_mevmlc.jpg`,
  poll: `${BASE}v1798609255/IMG-20261230-WA0007_mt6nvz.jpg`,
  location: `${BASE}v1798609255/IMG-20261230-WA0006_myujz9.jpg`,
  clip: `${BASE}v1798609255/IMG-20261230-WA0003_nq04ny.jpg`,
  files: `${BASE}v1798611140/IMG-20261230-WA0022_lqja1b.jpg`,
  camera: `${BASE}v1798609672/IMG-20261230-WA0009_p4ij5t.jpg`,
};
// Only some browsers (mainly Android Chrome) let a web app open the phone's contacts.
type Picked = { name?: string[]; tel?: string[] };
type Contacts = { select: (props: string[]) => Promise<Picked[]> };
const contacts = (typeof navigator !== 'undefined' && 'ContactsManager' in window ? (navigator as Navigator & { contacts?: Contacts }).contacts : undefined);

export const Icon = ({ src, size = 36 }: { src: string; size?: number }) => (
  <img src={src} alt="" width={size} height={size} style={{ borderRadius: '999px', objectFit: 'cover', display: 'block' }} />
);
export const mapUrl = (lat: number, lng: number) => `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;

type Props = {
  onFiles: (e: ChangeEvent<HTMLInputElement>) => void;
  onPoll: () => void;
  onText: (text: string) => void;
  onLocation: (live: boolean) => void;
};

export function AttachMenu({ onFiles, onPoll, onText, onLocation }: Props) {
  const [view, setView] = useState<'' | 'menu' | 'location' | 'camera' | 'event'>('');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLInputElement>(null);
  const doc = useRef<HTMLInputElement>(null);
  const picked = (e: ChangeEvent<HTMLInputElement>) => { setView(''); onFiles(e); e.target.value = ''; };
  const pickContact = async () => {
    setView('');
    try {
      const [c] = (await contacts?.select(['name', 'tel'])) ?? [];
      if (c?.tel?.[0]) onText(`👤 Contact\n${c.name?.[0] || 'Contact'}\n${c.tel[0]}`);
    } catch { /* closed without choosing */ }
  };
  const items = [
    { label: 'Gallery', icon: <Icon src={ICONS.gallery} size={48} />, run: () => gallery.current?.click() },
    { label: 'Camera', icon: <Icon src={ICONS.camera} size={48} />, run: () => setView('camera') },
    { label: 'Location', icon: <Icon src={ICONS.location} size={48} />, run: () => setView('location') },
    ...(contacts ? [{ label: 'Contact', icon: <User />, run: () => void pickContact() }] : []),
    { label: 'Document', icon: <Icon src={ICONS.files} size={48} />, run: () => doc.current?.click() },
    { label: 'Poll', icon: <Icon src={ICONS.poll} size={48} />, run: () => { setView(''); onPoll(); } },
    { label: 'Event', icon: <CalendarDays />, run: () => { setA(''); setB(''); setView('event'); } },
  ];
  const field = 'w-full rounded-xl border border-pink px-3 py-2 text-base';
  const action = 'w-full rounded-xl bg-pink px-3 py-3 text-sm font-semibold text-ink';
  const send = () => {
    if (!a.trim() || !b.trim()) return;
    onText(`📅 Event\n${a.trim()}\n${new Date(b).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`);
    setView('');
  };

  return (
    <div className="relative flex shrink-0 items-center gap-1">
      <input ref={gallery} type="file" accept="image/*,video/*" multiple hidden onChange={picked} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={picked} />
      <input ref={video} type="file" accept="video/*" capture="environment" hidden onChange={picked} />
      <input ref={doc} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip" hidden onChange={picked} />
      <button type="button" aria-label="Attach" onClick={() => setView(view ? '' : 'menu')}><Icon src={ICONS.clip} /></button>
      {view ? (
        <div className="absolute bottom-12 left-0 z-30 w-[min(280px,calc(100vw-32px))] rounded-3xl border border-pink bg-white p-3 shadow-lift">
          {view === 'menu' ? (
            <div className="grid grid-cols-3 gap-3">
              {items.map((i) => (
                <button key={i.label} type="button" onClick={i.run} className="flex flex-col items-center gap-1 text-xs font-semibold">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-pink">{i.icon}</span>{i.label}
                </button>
              ))}
            </div>
          ) : view === 'camera' ? (
            <div className="space-y-2">
              <button type="button" className={action} onClick={() => camera.current?.click()}>Take a photo</button>
              <button type="button" className={action} onClick={() => video.current?.click()}>Record a video</button>
            </div>
          ) : view === 'location' ? (
            <div className="space-y-2">
              <button type="button" className={action} onClick={() => { setView(''); onLocation(false); }}>Send current location</button>
              <button type="button" className={action} onClick={() => { setView(''); onLocation(true); }}>Share live location (15 min)</button>
            </div>
          ) : (
            <div className="space-y-2">
              <input className={field} placeholder="Event name" value={a} onChange={(e) => setA(e.target.value)} />
              <input className={field} type="datetime-local" value={b} onChange={(e) => setB(e.target.value)} />
              <button type="button" className={action} onClick={send}>Send</button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Draws stickers, location, contact and event messages; returns null for ordinary text. */
export function SpecialCard({ text }: { text: string }) {
  const [head, one = '', two = ''] = text.split('\n');
  const box = { display: 'block', minWidth: '180px', fontSize: '14px', lineHeight: 1.5 } as const;
  const sticker = /^\[sticker (\d+)\]$/.exec(text);
  const src = sticker ? STICKERS[Number(sticker[1]) - 1] : undefined;
  if (src) return <img src={src} alt="Sticker" style={{ display: 'block', width: '120px', height: '120px', objectFit: 'contain', borderRadius: '12px' }} />;
  if (head.startsWith('📍') && one.startsWith('https://maps.google.com/'))
    return <a href={one} target="_blank" rel="noreferrer" style={box}><b>{head}</b><br /><u>Open in Maps</u></a>;
  if (head === '👤 Contact')
    return <a href={`tel:${two.replace(/[^\d+]/g, '')}`} style={box}><b>👤 {one}</b><br />{two}</a>;
  if (head === '📅 Event') return <div style={box}><b>📅 {one}</b><br />{two}</div>;
  return null;
}
