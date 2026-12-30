// App shell: desktop sidebar, mobile bottom navigation, top bar with the
// notification bell, and an install prompt once the browser offers one.
import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from '@/legacy/router-compat';
import { Download, Home, MessageCircle, Search, Settings, Sparkles, WifiOff, CheckCheck, Heart, Reply, ImagePlus, Album, MapPin } from 'lucide-react';
import { MediaIcon, BellIcon, ChatIcon, CountdownIcon, GoalsIcon, HomeIcon, PrayerIcon, SearchIcon, SettingsIcon, WishIcon } from './icons';
import { useData } from '../lib/data';
import { Avatar, Badge } from './ui';
import { cx, shortDate, snippet } from '../lib/utils';
import type { NotificationRow } from '../lib/types';

type NavItem = { to: string; label: string; icon: ElementType; end?: boolean; mobile?: boolean };

const NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: HomeIcon, end: true, mobile: true },
  { to: '/chat', label: 'Chat', icon: ChatIcon, mobile: true },
  { to: '/goals', label: 'Goals', icon: GoalsIcon, mobile: true },
  { to: '/wishlists', label: 'Wish list', icon: WishIcon },
  { to: '/outings', label: 'Outings', icon: MapPin },
  { to: '/countdowns', label: 'Countdowns', icon: CountdownIcon },
  { to: '/prayers', label: 'Prayers', icon: PrayerIcon },
  { to: '/media', label: 'Media', icon: MediaIcon, mobile: true },
  { to: '/search', label: 'Search', icon: SearchIcon, mobile: true },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

function useInstallPrompt() {
  const [event, setEvent] = useState<InstallPromptEvent | null>(null);
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);
  const install = async () => {
    if (!event) return;
    await event.prompt();
    setEvent(null);
  };
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone);
  return { canInstall: Boolean(event) && !standalone, install, standalone };
}

function notificationText(n: NotificationRow, actorName: string, albumTitle?: string): { title: string; body: string } {
  switch (n.type) {
    case 'message':
      return { title: `${actorName} sent a message`, body: n.preview };
    case 'reply':
      return { title: `${actorName} replied to your message`, body: n.preview };
    case 'reaction':
      return { title: `${actorName} reacted ${n.emoji ?? ''}`, body: n.preview };
    case 'media':
      return { title: `${actorName} shared a photo or video`, body: n.preview || 'Tap to see it' };
    case 'album':
      return { title: `${actorName} added to an album`, body: albumTitle ? `"${albumTitle}"` : 'Tap to see it' };
    default:
      return { title: 'New activity', body: n.preview };
  }
}

function notificationTarget(n: NotificationRow): string | null {
  if (n.message_id) return `/chat?message=${n.message_id}`;
  if (n.album_id) return '/goals';
  if (n.media_id) return `/media?item=${n.media_id}`;
  return null;
}

export function AppShell({ children, toolbar }: { children: ReactNode; toolbar?: ReactNode }) {
  const { me, members, unreadMessages, unreadNotifications, notifications, memberById, albums, markNotificationsRead, realtimeState } = useData();
  const navigate = useNavigate();
  const location = useLocation();
  const [panelOpen, setPanelOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const { canInstall, install } = useInstallPrompt();

  useEffect(() => {
    setPanelOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!panelOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setPanelOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [panelOpen]);

  const title = location.pathname === '/dashboard' ? 'Home' : NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))?.label ?? 'Our Little Space';

  // Chat fills the screen and scrolls inside itself; other pages scroll normally.
  const isChat = location.pathname.startsWith('/chat');

  const openNotification = (n: NotificationRow) => {
    const target = notificationTarget(n);
    setPanelOpen(false);
    if (target) navigate(target);
  };

  return (
    <div className={cx('flex', isChat ? 'h-dvh overflow-hidden' : 'min-h-dvh')}>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-r border-pink/60 bg-white/70 px-4 py-6 lg:flex">
        <NavLink to="/" className="px-3">
          <div className="font-display text-[26px] font-semibold leading-none tracking-tight text-ink">
            Our Little Space <span className="text-rose">♡</span>
          </div>
          <p className="mt-2 text-[13px] leading-snug text-muted">A little corner of the internet, just for us.</p>
        </NavLink>
        <nav className="mt-8 flex flex-col gap-1">
          {NAV.map((item) => {
            const badge = item.to === '/chat' ? unreadMessages : 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cx('flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[15px] font-semibold transition', isActive ? 'bg-pink text-ink shadow-soft' : 'text-muted hover:bg-pink/50 hover:text-ink')
                }
              >
                <item.icon className="h-5 w-5" strokeWidth={2} />
                <span>{item.label}</span>
                {badge > 0 ? (
                  <span className="ml-auto rounded-full bg-rose px-2 py-0.5 text-[11px] font-bold text-white">{badge}</span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>
        <div className="mt-auto space-y-3">
          {canInstall ? (
            <button onClick={install} className="flex w-full items-center gap-2 rounded-2xl bg-lavender px-3 py-2.5 text-[13px] font-semibold text-ink transition hover:bg-lavender-deep">
              <Download className="h-4 w-4" /> Install the app
            </button>
          ) : null}
          <div className="flex items-center gap-3 rounded-2xl border border-pink/60 bg-white px-3 py-2.5">
            <Avatar member={me} size={38} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{me?.display_name}</p>
              <p className="text-[12px] text-muted">{members.length} of 3 members</p>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-bg/85 px-4 py-3 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-3 lg:hidden">
            <NavLink to="/" className="font-display text-[20px] font-semibold text-ink">
              Our Little Space <span className="text-rose">♡</span>
            </NavLink>
          </div>
          <h1 className="hidden font-display text-[22px] font-semibold text-ink lg:block">{title}</h1>
          <div className="flex items-center gap-2">
            {toolbar}
            {realtimeState === 'offline' ? (
              <span className="hidden items-center gap-1.5 rounded-full bg-cream px-3 py-1 text-[12px] font-semibold text-muted sm:inline-flex" title="Live updates are reconnecting">
                <WifiOff className="h-3.5 w-3.5" /> Reconnecting…
              </span>
            ) : null}
            <div className="relative" ref={panelRef}>
              <button
                onClick={() => {
                  setPanelOpen((v) => !v);
                }}
                className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink transition hover:bg-pink"
                aria-label={unreadNotifications ? `${unreadNotifications} unread notifications` : 'Notifications'}
                aria-expanded={panelOpen}
              >
                <BellIcon className="h-7 w-7" />
                {unreadNotifications > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose px-1 text-[11px] font-bold text-white">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>
                ) : null}
              </button>
              {panelOpen ? (
                <div
                  className="absolute right-0 top-12 z-40 w-[min(92vw,380px)] animate-fade-up overflow-hidden rounded-3xl border border-white/70 bg-white shadow-lift"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b border-pink/50 px-4 py-3">
                    <p className="font-display text-lg font-semibold text-ink">Notifications</p>
                    {unreadNotifications > 0 ? (
                      <button onClick={() => markNotificationsRead().catch(() => undefined)} className="flex items-center gap-1 text-[13px] font-semibold text-rose-ink hover:underline">
                        <CheckCheck className="h-4 w-4" /> Mark all read
                      </button>
                    ) : null}
                  </div>
                  <ul className="max-h-[60vh] overflow-y-auto">
                    {notifications.length === 0 ? (
                      <li className="px-4 py-10 text-center text-sm text-muted">Nothing yet. When someone messages, replies or shares a photo, it shows up here.</li>
                    ) : (
                      notifications.map((n) => {
                        const actor = n.actor_id ? memberById[n.actor_id] : null;
                        const album = n.album_id ? albums.find((a) => a.id === n.album_id) : undefined;
                        const text = notificationText(n, actor?.display_name ?? 'Someone', album?.title);
                        const Icon = n.type === 'reaction' ? Heart : n.type === 'reply' ? Reply : n.type === 'media' ? ImagePlus : n.type === 'album' ? Album : MessageCircle;
                        return (
                          <li key={n.id}>
                            <button onClick={() => openNotification(n)} className={cx('flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-cream/70', !n.read_at && 'bg-pink/40')}>
                              <Avatar member={actor ?? null} size={36} />
                              <div className="min-w-0 flex-1">
                                <p className={cx('text-sm', n.read_at ? 'text-ink' : 'font-semibold text-ink')}>{text.title}</p>
                                <p className="truncate text-[13px] text-muted">{snippet(text.body, 70)}</p>
                                <p className="mt-0.5 text-[11px] text-muted/80">{shortDate(n.created_at)}</p>
                              </div>
                              <Icon className="h-4 w-4 shrink-0 text-rose" />
                            </button>
                          </li>
                        );
                      })
                    )}
                  </ul>
                </div>
              ) : null}
            </div>
            <NavLink to="/settings" className="rounded-full ring-rose/40 transition hover:ring-4 lg:hidden" aria-label="Settings">
              <Avatar member={me} size={48} />
            </NavLink>
          </div>
        </header>

        <main className={cx('flex-1', isChat ? 'flex min-h-0 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0' : 'px-4 pb-28 pt-5 lg:px-8 lg:pb-12 lg:pt-8')}>
          <div className={isChat ? 'min-h-0 w-full flex-1' : 'mx-auto w-full max-w-5xl'}>{children}</div>
        </main>

        {/* Mobile bottom nav */}
        <nav className="fixed inset-x-0 bottom-0 z-30 rounded-t-[32px] bg-white/95 shadow-lift pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden" aria-label="Primary">
          <ul className="grid grid-cols-5">
            {NAV.filter((n) => n.mobile).map((item) => {
              const badge = item.to === '/chat' ? unreadMessages : 0;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => cx('relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition', isActive ? 'text-rose-ink' : 'text-muted')}
                  >
                    {({ isActive }) => (
                      <>
                        <span className={cx('absolute top-0 h-1 w-10 rounded-full transition', isActive ? 'bg-rose-ink' : 'bg-transparent')} />
                        <span className="relative">
                          <item.icon className={cx('h-6 w-6', isActive && item.to === '/' && 'fill-current')} strokeWidth={1.8} />
                          {badge > 0 ? <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose px-1 text-[10px] font-bold text-white">{badge}</span> : null}
                        </span>
                        {item.label}
                      </>
                    )}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}

/** Small pill used on the home page and chat header. */
export function LivePill({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-lavender px-3 py-1 text-[12px] font-semibold text-ink">
      <Sparkles className="h-3.5 w-3.5 text-rose" /> {label ?? 'Live'}
    </span>
  );
}

export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return <Badge className={className}>{count} new</Badge>;
}
