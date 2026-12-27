// Authentication pages: first-time setup, sign in, password recovery and
// accepting an invitation. There is deliberately no public sign-up form.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from '@/legacy/router-compat';
import type { AuthError } from '@supabase/supabase-js';
import { Eye, EyeOff, Heart, KeyRound, Mail, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, callFunction, FunctionsError } from '../lib/supabase';
import { Button, Field, Input } from '../components/ui';
import { errorMessage } from '../lib/utils';

export function AuthShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="auth-shell relative flex min-h-dvh items-center justify-center overflow-hidden bg-bg px-4 py-10">
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-pink/70 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-lavender/80 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute right-1/3 top-1/4 h-40 w-40 rounded-full bg-cream blur-2xl" />
      <div className="relative w-full max-w-md">
        <Link to="/auth" className="mb-6 block text-center">
          <div className="inline-flex items-center gap-2 font-display text-[30px] font-semibold tracking-tight text-ink">
            Our Little Space <Heart className="h-6 w-6 fill-rose text-rose" />
          </div>
          <p className="mt-1 text-sm text-muted">A little corner of the internet, just for us.</p>
        </Link>
        <div className="rounded-3xl border border-white/70 bg-white/85 p-6 shadow-lift backdrop-blur-sm sm:p-8">{children}</div>
        {footer ? <div className="mt-5 text-center text-sm text-muted">{footer}</div> : null}
      </div>
    </div>
  );
}

function PasswordInput(props: { value: string; onChange: (v: string) => void; placeholder?: string; autoComplete?: string; id?: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={props.id}
        type={show ? 'text' : 'password'}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={props.placeholder ?? 'Your password'}
        autoComplete={props.autoComplete ?? 'current-password'}
        autoFocus={props.autoFocus}
        className="pr-12"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-3 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-pink hover:text-ink"
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (password.length > 128) return 'That password is too long (128 characters max).';
  return null;
}

/* ----------------------------------------------------------------- Sign in */

export function SignInPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      navigate(params.get('from') ?? '/', { replace: true });
    } catch (err) {
      const authErr = err as AuthError;
      setError(authErr?.code === 'email_not_confirmed' ? 'This account has not finished setting up yet. Open the invitation email you received.' : errorMessage(err, 'That email and password combination does not match.'));
      setBusy(false);
    }
  };

  return (
    <AuthShell
      footer={
        <>
          <Link to="/forgot-password" className="font-semibold text-rose-ink hover:underline">
            Forgot your password?
          </Link>
          <span className="mx-2 text-muted/50">·</span>
          <Link to="/setup" className="font-semibold text-rose-ink hover:underline">
            First time here? Set up the space
          </Link>
        </>
      }
    >
      <h1 className="font-display text-[28px] font-semibold text-ink">Welcome back</h1>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">Sign in to see what the others have been sharing.</p>
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <Field label="Email" htmlFor="email">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="pl-11" />
          </div>
        </Field>
        <Field label="Password" htmlFor="password" error={error ?? undefined}>
          <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" />
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!email || !password}>
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ Setup */

export function SetupPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = password ? passwordProblem(password) : null;
  const mismatch = confirm && confirm !== password ? 'The two passwords do not match.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (problem || mismatch) return;
    setBusy(true);
    try {
      await callFunction('invite', { action: 'bootstrap', email, password, display_name: name }, { 'x-bootstrap-secret': secret });
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      toast.success('Your space is ready. Invite the other two from Settings.');
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof FunctionsError) {
        setError(
          err.code === 'already_bootstrapped'
            ? 'This space already has an administrator. Ask them for an invitation.'
            : err.code === 'forbidden'
              ? 'The setup secret is not correct. It must match the BOOTSTRAP_SECRET configured in the project.'
              : err.message,
        );
      } else {
        setError(errorMessage(err));
      }
      setBusy(false);
    }
  };

  return (
    <AuthShell
      footer={
        <Link to="/auth" className="font-semibold text-rose-ink hover:underline">
          Back to sign in
        </Link>
      }
    >
      <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-lavender px-3 py-1 text-[12px] font-semibold text-ink">
        <Sparkles className="h-3.5 w-3.5 text-rose" /> One-time setup
      </div>
      <h1 className="font-display text-[28px] font-semibold text-ink">Create the administrator</h1>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">
        This creates the first of the three members. Afterwards everyone else joins through an invitation you send from Settings. The setup secret is the <span className="font-mono text-[13px]">BOOTSTRAP_SECRET</span> value
        configured in your project — it is never stored in the app.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <Field label="Your name" htmlFor="name">
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="How the others will see you" maxLength={40} autoFocus />
        </Field>
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </Field>
        <Field label="Password" htmlFor="password" error={problem ?? undefined}>
          <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" />
        </Field>
        <Field label="Repeat password" htmlFor="confirm" error={mismatch ?? undefined}>
          <PasswordInput id="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Repeat your password" />
        </Field>
        <Field label="Setup secret" htmlFor="secret">
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input id="secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="BOOTSTRAP_SECRET" className="pl-11" autoComplete="off" />
          </div>
        </Field>
        {error ? <p className="rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p> : null}
        <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!name || !email || !password || !confirm || !secret}>
          Create my space
        </Button>
      </form>
    </AuthShell>
  );
}

/* -------------------------------------------------------- Forgot password */

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await callFunction('recover', { email });
      setSent(true);
    } catch (err) {
      setError(err instanceof FunctionsError ? err.message : errorMessage(err, 'Could not request a reset right now.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      footer={
        <Link to="/auth" className="font-semibold text-rose-ink hover:underline">
          Back to sign in
        </Link>
      }
    >
      <h1 className="font-display text-[28px] font-semibold text-ink">Reset your password</h1>
      {sent ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-2xl bg-lavender px-4 py-4 text-[15px] leading-relaxed text-ink">If that address belongs to a member, a reset link is on its way. Check your inbox and follow the link to choose a new password.</div>
          <Button variant="secondary" className="w-full" onClick={() => setSent(false)}>
            Use a different address
          </Button>
        </div>
      ) : (
        <>
          <p className="mt-1.5 text-[15px] leading-relaxed text-muted">Enter the email you signed up with and we will send you a secure link.</p>
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <Field label="Email" htmlFor="email" error={error ?? undefined}>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="pl-11" autoFocus />
              </div>
            </Field>
            <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!email}>
              Send reset link
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}

/* ------------------------------------------------------- Reset password */

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const navigate = useNavigate();
  const [state, setState] = useState<'verifying' | 'ready' | 'error'>('verifying');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = password ? passwordProblem(password) : null;
  const mismatch = confirm && confirm !== password ? 'The two passwords do not match.' : null;

  useEffect(() => {
    if (!token) return setState('error');
    supabase.auth
      .verifyOtp({ type: 'recovery', token_hash: token })
      .then(({ error }) => setState(error ? 'error' : 'ready'))
      .catch(() => setState('error'));
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (problem || mismatch) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.success('Your password has been updated.');
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <h1 className="font-display text-[28px] font-semibold text-ink">Choose a new password</h1>
      {state === 'verifying' ? (
        <p className="mt-4 text-[15px] text-muted">Checking your link…</p>
      ) : state === 'error' ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-2xl bg-danger/10 px-4 py-4 text-[15px] leading-relaxed text-danger">This reset link is invalid or has expired. Request a fresh one and try again.</div>
          <Link to="/forgot-password">
            <Button variant="secondary" className="w-full">
              Request a new link
            </Button>
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-1.5 text-[15px] leading-relaxed text-muted">Pick something only you know. At least 8 characters.</p>
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <Field label="New password" htmlFor="password" error={problem ?? undefined}>
              <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" autoFocus />
            </Field>
            <Field label="Repeat password" htmlFor="confirm" error={mismatch ?? error ?? undefined}>
              <PasswordInput id="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Repeat your password" />
            </Field>
            <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!password || !confirm}>
              Save new password
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}

/* ------------------------------------------------------ Accept invitation */

export function JoinPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const navigate = useNavigate();
  const [state, setState] = useState<'verifying' | 'ready' | 'error'>('verifying');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = password ? passwordProblem(password) : null;
  const mismatch = confirm && confirm !== password ? 'The two passwords do not match.' : null;

  useEffect(() => {
    if (!token) return setState('error');
    (async () => {
      const { data, error } = await supabase.auth.verifyOtp({ type: 'invite', token_hash: token });
      if (error || !data.session) return setState('error');
      const { data: member } = await supabase.from('members').select('display_name').eq('user_id', data.session.user.id).maybeSingle();
      setName(member?.display_name ?? data.session.user.email?.split('@')[0] ?? '');
      setState('ready');
    })().catch(() => setState('error'));
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (problem || mismatch) return;
    setBusy(true);
    try {
      const { error: pwError } = await supabase.auth.updateUser({ password });
      if (pwError) throw pwError;
      const { error: acceptError } = await supabase.rpc('accept_invitation');
      if (acceptError) throw acceptError;
      if (name.trim()) {
        await supabase.from('members').update({ display_name: name.trim() }).eq('user_id', (await supabase.auth.getUser()).data.user?.id);
      }
      toast.success(`Welcome to the space${name.trim() ? `, ${name.trim().split(' ')[0]}` : ''} ♡`);
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-pink px-3 py-1 text-[12px] font-semibold text-rose-ink">
        <Heart className="h-3.5 w-3.5 fill-rose text-rose" /> You are invited
      </div>
      <h1 className="font-display text-[28px] font-semibold text-ink">Join Our Little Space</h1>
      {state === 'verifying' ? (
        <p className="mt-4 text-[15px] text-muted">Checking your invitation…</p>
      ) : state === 'error' ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-2xl bg-danger/10 px-4 py-4 text-[15px] leading-relaxed text-danger">This invitation link is invalid or has expired. Ask the administrator to send it again.</div>
          <Link to="/auth">
            <Button variant="secondary" className="w-full">
              Go to sign in
            </Button>
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-1.5 text-[15px] leading-relaxed text-muted">Choose a password so only you can get in. You can change everything else later in Settings.</p>
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <Field label="Your name" htmlFor="name">
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus />
            </Field>
            <Field label="Choose a password" htmlFor="password" error={problem ?? undefined}>
              <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" />
            </Field>
            <Field label="Repeat password" htmlFor="confirm" error={mismatch ?? error ?? undefined}>
              <PasswordInput id="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Repeat your password" />
            </Field>
            <Button type="submit" className="w-full" size="lg" loading={busy} disabled={!password || !confirm}>
              Step inside
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
