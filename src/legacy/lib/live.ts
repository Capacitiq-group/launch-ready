import { useEffect } from 'react';
import { toast } from 'sonner';
import { supabase } from './supabase';

/** Loads now, and again whenever one of the tables changes. */
export function useLive(name: string, tables: string, load: () => Promise<void>) {
  useEffect(() => {
    void load();
    const channel = supabase.channel(name);
    for (const table of tables.split(' ')) channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => void load());
    channel.subscribe();
    return () => void supabase.removeChannel(channel);
  }, [name, tables, load]);
}

export async function run(query: PromiseLike<{ error: { message: string } | null }>, after: () => unknown) {
  const { error } = await query;
  if (error) toast.error(error.message);
  await after();
}
