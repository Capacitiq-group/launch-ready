// Polls shared by the chat timeline and the Polls page.
import { useCallback, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { BarChart3, CheckCircle2, Circle, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { run, useLive } from '../lib/live';
import { Button, Input } from './ui';

export type Poll = {
  id: string;
  created_by: string;
  created_at: string;
  question: string;
  options: string[];
  allow_multiple?: boolean;
  poll_votes: { user_id: string; choice: number }[];
};

export function usePolls(channel: string) {
  const [polls, setPolls] = useState<Poll[]>([]);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('polls').select('*, poll_votes(user_id, choice)').order('created_at', { ascending: true });
    if (error) return void toast.error(error.message);
    setPolls((data ?? []) as Poll[]);
  }, []);
  useLive(channel, 'polls poll_votes', load);
  return { polls, load };
}

async function vote(poll: Poll, userId: string, choice: number, load: () => unknown) {
  const mine = () => supabase.from('poll_votes').delete().eq('poll_id', poll.id).eq('user_id', userId);
  const chosen = poll.poll_votes.some((v) => v.user_id === userId && v.choice === choice);
  const row = { poll_id: poll.id, user_id: userId, choice };
  // Tapping your choice again removes it, as in WhatsApp.
  if (chosen) return run(mine().eq('choice', choice), load);
  if (poll.allow_multiple) return run(supabase.from('poll_votes').insert(row), load);
  const { error } = await mine();
  if (error) return void toast.error(error.message);
  return run(supabase.from('poll_votes').upsert(row), load);
}

export function PollCard({ poll, meId, nameOf, load }: { poll: Poll; meId: string | null; nameOf: (id: string) => string; load: () => unknown }) {
  const most = Math.max(1, ...poll.options.map((_, i) => poll.poll_votes.filter((v) => v.choice === i).length));
  return (
    <div className="w-full max-w-sm space-y-3 rounded-3xl border border-pink-deep bg-white p-4 text-left text-ink">
      <div>
        <p className="text-[16px] font-semibold leading-snug">{poll.question}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
          <BarChart3 className="h-3.5 w-3.5" /> {poll.allow_multiple ? 'Select one or more' : 'Select one'}
        </p>
      </div>
      {poll.options.map((option, i) => {
        const voters = poll.poll_votes.filter((v) => v.choice === i);
        const chosen = voters.some((v) => v.user_id === meId);
        const Icon = chosen ? CheckCircle2 : Circle;
        return (
          <button key={i} type="button" aria-pressed={chosen} disabled={!meId} onClick={() => meId && void vote(poll, meId, i, load)} className="block w-full text-left">
            <span className="flex items-center gap-2 text-sm">
              <Icon className={`h-5 w-5 shrink-0 ${chosen ? 'text-rose' : 'text-muted'}`} />
              <span className="min-w-0 flex-1 break-words">{option}</span>
              <span className="font-semibold">{voters.length}</span>
            </span>
            <span className="ml-7 mt-1 block h-2 overflow-hidden rounded-full bg-pink">
              <span className="block h-full rounded-full bg-rose transition-all" style={{ width: `${(voters.length / most) * 100}%` }} />
            </span>
            {voters.length > 0 && <span className="ml-7 mt-1 block text-xs text-muted">{voters.map((v) => nameOf(v.user_id)).join(', ')}</span>}
          </button>
        );
      })}
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span>
          {nameOf(poll.created_by)}, {new Date(poll.created_at).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </span>
        {poll.created_by === meId && (
          <button type="button" className="underline" onClick={() => { if (window.confirm('Delete this poll?')) void run(supabase.from('polls').delete().eq('id', poll.id), load); }}>
            Delete poll
          </button>
        )}
      </div>
    </div>
  );
}

export function PollForm({ onCreated }: { onCreated: () => unknown }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const filled = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || filled.length < 2) return void toast.error('Add a question and at least two options.');
    setSaving(true);
    const row = { question: question.trim(), options: filled, ...(multiple ? { allow_multiple: true } : {}) };
    const { error } = await supabase.from('polls').insert(row);
    setSaving(false);
    if (error) return void toast.error(error.message);
    setQuestion('');
    setOptions(['', '']);
    setMultiple(false);
    await onCreated();
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question" maxLength={200} aria-label="Question" />
      {options.map((o, i) => (
        <Input key={i} value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} maxLength={80} aria-label={`Option ${i + 1}`} />
      ))}
      {options.length < 12 && (
        <button type="button" className="flex items-center gap-1 text-sm font-semibold text-rose-ink" onClick={() => setOptions([...options, ''])}>
          <Plus className="h-4 w-4" /> Add option
        </button>
      )}
      <label className="flex items-center gap-2 py-1 text-sm text-ink">
        <input type="checkbox" checked={multiple} onChange={(e) => setMultiple(e.target.checked)} /> Allow multiple answers
      </label>
      <Button type="submit" disabled={saving}>Send poll</Button>
    </form>
  );
}
