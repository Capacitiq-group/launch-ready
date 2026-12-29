import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from './supabase';
import { useLive } from './live';

export type Countdown = { id: string; title: string; day: string; yearly: boolean };
export type Upcoming = Countdown & { days: number; date: Date };

function upcoming(c: Countdown): Upcoming {
  const [y = 0, m = 1, d = 1] = c.day.split('-').map(Number);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  let at = Date.UTC(c.yearly ? now.getFullYear() : y, m - 1, d);
  if (c.yearly && at < today) at = Date.UTC(now.getFullYear() + 1, m - 1, d);
  return { ...c, days: Math.round((at - today) / 86400000), date: new Date(at) };
}

export const when = (days: number) => (days === 0 ? 'Today! 🎉' : days === 1 ? 'Tomorrow' : days > 0 ? `${days} days to go` : 'Passed');

/** Soonest first, with past one-off dates at the end. */
export function useCountdowns(channel: string) {
  const [list, setList] = useState<Upcoming[]>([]);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('countdowns').select('*');
    if (error) return void toast.error(error.message);
    setList(((data ?? []) as Countdown[]).map(upcoming).sort((a, b) => Number(a.days < 0) - Number(b.days < 0) || a.days - b.days));
  }, []);
  useLive(channel, 'countdowns', load);
  return { list, load };
}
