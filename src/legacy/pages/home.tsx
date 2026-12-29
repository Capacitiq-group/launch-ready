// Home: next countdown, shortcuts, welcome card and the latest messages.
import { Link } from '@/legacy/router-compat';
import { ArrowRight, BarChart3, CalendarDays, Gift, HeartHandshake, MapPin } from 'lucide-react';
import { useData, useLatestMessages } from '../lib/data';
import { useCountdowns, when } from '../lib/countdown';
import { Avatar, AvatarStack } from '../components/ui';
import { parseBody } from './chat';
import { firstWord, shortDate, snippet } from '../lib/utils';

const SHORTCUTS = [
  { to: '/countdowns', label: 'Countdowns', icon: CalendarDays },
  { to: '/prayers', label: 'Prayers', icon: HeartHandshake },
  { to: '/polls', label: 'Polls', icon: BarChart3 },
  { to: '/wishlists', label: 'Wishes', icon: Gift },
];

export function HomePage() {
  const { me, members, memberById } = useData();
  const latest = useLatestMessages(3);
  const next = useCountdowns('home-countdown').list.find((c) => c.days >= 0);

  return (
    <div className="mx-auto max-w-xl space-y-4 lg:grid lg:max-w-none lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
      <Link to="/countdowns" className="relative flex items-center gap-4 overflow-hidden rounded-[28px] bg-gradient-to-br from-[#9a2a57] to-[#5e0a30] px-5 py-6 text-white shadow-lift lg:col-span-2 lg:px-8 lg:py-8">
        <span aria-hidden className="pointer-events-none absolute -right-2 -top-10 text-[190px] leading-none text-white/10">♡</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{next ? next.title : 'Nothing coming up'}</span>
          <span className="block font-display text-[25px] font-semibold leading-tight">{next ? when(next.days) : 'Add a date'}</span>
        </span>
        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20">
          <ArrowRight className="h-5 w-5" />
        </span>
      </Link>

      <div className="grid grid-cols-4 gap-3 lg:col-span-2 lg:gap-6">
        {SHORTCUTS.map((s) => (
          <Link key={s.to} to={s.to} className="flex flex-col items-center gap-2 rounded-3xl bg-pink py-5 text-ink transition active:scale-95">
            <s.icon className="h-7 w-7 text-rose-ink" strokeWidth={1.7} />
            <span className="text-[12px] font-semibold">{s.label}</span>
          </Link>
        ))}
      </div>

      <section className="relative overflow-hidden rounded-[28px] bg-white/80 p-6 shadow-card">
        <span aria-hidden className="pointer-events-none absolute -right-3 -top-6 text-[170px] leading-none text-pink">♥</span>
        <div className="relative">
          <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-rose-ink">Our Little Space ♡</p>
          <h1 className="mt-2 font-display text-[36px] font-semibold leading-tight text-ink">
            Hi {me ? firstWord(me.display_name) : 'there'} <span className="text-rose">♡</span>
          </h1>
          <p className="mt-1 max-w-[16rem] text-[15px] leading-relaxed text-ink/80">A little corner of the internet, just for us.</p>
          <div className="mt-4 flex items-center gap-3">
            <AvatarStack members={members} size={44} />
            <p className="text-[12px] text-ink/80">
              {members.length} of 3 · {members.map((m) => firstWord(m.display_name)).join(' · ')}
            </p>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3 mt-6 flex items-center justify-between lg:mt-0">
          <h2 className="font-display text-[24px] font-semibold text-ink">Recent messages</h2>
          <Link to="/chat" className="inline-flex items-center gap-1 text-sm font-semibold text-rose-ink">
            See all <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="divide-y divide-pink rounded-[28px] bg-white/80 shadow-card">
          {latest.length === 0 && <p className="p-6 text-center text-sm text-muted">No messages yet.</p>}
          {latest.map((m) => (
            <Link key={m.id} to={`/chat?message=${m.id}`} className="flex items-center gap-4 px-5 py-3.5">
              <Avatar member={memberById[m.user_id]} size={48} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-ink">{memberById[m.user_id]?.display_name ?? 'Someone'}</span>
                <span className="block truncate text-sm text-muted">{m.deleted_at ? 'Deleted message' : snippet(parseBody(m.body).text, 70) || 'Shared an attachment'}</span>
              </span>
              <span className="shrink-0 text-[12px] text-muted">{shortDate(m.created_at)}</span>
            </Link>
          ))}
        </div>
      </section>

      <Link to="/outings" className="flex items-center justify-center gap-2 py-2 text-sm font-semibold text-rose-ink lg:hidden">
        <MapPin className="h-4 w-4" /> Outings
      </Link>
    </div>
  );
}
