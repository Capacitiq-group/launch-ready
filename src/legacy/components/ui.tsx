// Small design-system primitives shared by every page.
import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { Loader2, X, AlertCircle } from 'lucide-react';
import { cx, initials } from '../lib/utils';
import { useSignedUrl } from '../lib/signed-urls';
import type { Member } from '../lib/types';

/* ------------------------------------------------------------------ Button */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean | undefined;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant = 'primary', size = 'md', loading, children, disabled, ...props }, ref) {
  const variants: Record<string, string> = {
    primary: 'bg-rose text-white shadow-[0_8px_20px_-10px_rgba(197,139,162,0.7)] hover:bg-rose-deep active:scale-[0.98]',
    secondary: 'bg-pink text-ink hover:bg-pink-deep active:scale-[0.98]',
    soft: 'bg-lavender text-ink hover:bg-lavender-deep active:scale-[0.98]',
    ghost: 'bg-transparent text-muted hover:bg-pink/60 hover:text-ink',
    danger: 'bg-danger/10 text-danger hover:bg-danger/15',
  };
  const sizes: Record<string, string> = {
    sm: 'h-9 px-3.5 text-sm gap-1.5',
    md: 'h-11 px-5 text-[15px] gap-2',
    lg: 'h-12 px-6 text-base gap-2',
    icon: 'h-10 w-10 justify-center',
  };
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center rounded-full font-semibold transition-all duration-200 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose/50 disabled:opacity-50 disabled:pointer-events-none', variants[variant], sizes[size], className)}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
});

/* ------------------------------------------------------------------- Forms */

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={cx(
        'h-11 w-full rounded-2xl border border-line bg-white px-4 text-[15px] text-ink placeholder:text-muted/70 shadow-[0_1px_2px_rgba(64,55,64,0.04)] transition focus:border-rose/60 focus:outline-none focus:ring-4 focus:ring-rose/15 disabled:bg-cream/60',
        className,
      )}
      {...props}
    />
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cx(
        'w-full rounded-2xl border border-line bg-white px-4 py-3 text-[15px] text-ink placeholder:text-muted/70 shadow-[0_1px_2px_rgba(64,55,64,0.04)] transition focus:border-rose/60 focus:outline-none focus:ring-4 focus:ring-rose/15 disabled:bg-cream/60',
        className,
      )}
      {...props}
    />
  );
});

export function Field({ label, hint, error, children, htmlFor }: { label?: string; hint?: string; error?: string | undefined; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      {label ? (
        <label htmlFor={htmlFor} className="block text-[13px] font-semibold tracking-wide text-muted">
          {label}
        </label>
      ) : null}
      {children}
      {error ? <p className="text-[13px] text-danger">{error}</p> : hint ? <p className="text-[13px] text-muted">{hint}</p> : null}
    </div>
  );
}

export const Label = Field;

/* ------------------------------------------------------------------ Layout */

export function Card({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('rounded-3xl border border-white/60 bg-white/80 shadow-card backdrop-blur-sm', className)} {...props}>
      {children}
    </div>
  );
}

export function SectionTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="font-display text-[22px] font-semibold leading-tight text-ink">{title}</h2>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function PageTitle({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">{title}</h1>
        {subtitle ? <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p> : null}
      </div>
      {children}
    </header>
  );
}

/* ------------------------------------------------------------------ States */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-rose', className)} />;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted">
      <Spinner className="h-7 w-7" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-pink-deep bg-cream/40 px-6 py-12 text-center">
      {icon ? <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-pink text-rose">{icon}</div> : null}
      <h3 className="font-display text-xl font-semibold text-ink">{title}</h3>
      {description ? <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-danger/20 bg-danger/10 px-4 py-3 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1 leading-relaxed">{message}</p>
      {onRetry ? (
        <button onClick={onRetry} className="font-semibold underline-offset-2 hover:underline">
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-2xl bg-pink/60', className)} />;
}

/* -------------------------------------------------------- Password strength */

const STRENGTH_LABELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const;
const STRENGTH_COLORS = ['bg-danger/70', 'bg-danger/70', 'bg-cream-deep', 'bg-rose', 'bg-success'] as const;

/** 0–4 score from length plus character variety; used while choosing a new password. */
export function passwordScore(value: string): number {
  if (!value) return 0;
  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length;
  if (variety >= 2) score += 1;
  if (variety >= 3) score += 1;
  return Math.min(4, score);
}

export function PasswordStrength({ value, className }: { value: string; className?: string }) {
  if (!value) return null;
  const score = passwordScore(value);
  const label = STRENGTH_LABELS[score];
  return (
    <div className={cx('space-y-1.5', className)} aria-live="polite">
      <div className="flex gap-1.5">
        {[1, 2, 3, 4].map((level) => (
          <span key={level} className={cx('h-1.5 flex-1 rounded-full transition-colors', level <= score ? STRENGTH_COLORS[score] : 'bg-pink/60')} />
        ))}
      </div>
      <p className={cx('text-[12px] font-semibold', score <= 1 ? 'text-danger' : 'text-muted')}>
        Password strength: {label}
        {value.length < 8 ? ' · use at least 8 characters' : ''}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ Avatar */

const GRADIENTS = ['from-rose to-lavender-deep', 'from-lavender-deep to-cream-deep', 'from-rose-deep to-pink'];

export function Avatar({ member, size = 40, className, showRing }: { member?: Pick<Member, 'display_name' | 'avatar_path' | 'user_id'> | null | undefined; size?: number; className?: string | undefined; showRing?: boolean }) {
  const url = useSignedUrl(member?.avatar_path ?? null);
  const name = member?.display_name ?? '?';
  const gradient = member ? GRADIENTS[member.user_id.charCodeAt(0) % GRADIENTS.length] : GRADIENTS[0];
  const style = { width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.38)) };
  return (
    <span
      style={style}
      className={cx('relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-gradient-to-br font-semibold text-white', gradient, showRing && 'ring-2 ring-white', className)}
      title={name}
    >
      {url ? <img src={url} alt={name} className="h-full w-full object-cover" /> : <span aria-hidden="true">{initials(name) || '♡'}</span>}
    </span>
  );
}

export function AvatarStack({ members, size = 28, max = 3 }: { members: Pick<Member, 'display_name' | 'avatar_path' | 'user_id'>[]; size?: number; max?: number }) {
  const shown = members.slice(0, max);
  return (
    <span className="inline-flex items-center">
      {shown.map((m, i) => (
        <span key={m.user_id} style={{ marginLeft: i === 0 ? 0 : -size / 3, zIndex: shown.length - i }} className="inline-flex">
          <Avatar member={m} size={size} className="ring-2 ring-white" />
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ Dialog */

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ title, description, children, className, hideClose }: { title?: ReactNode; description?: ReactNode; children: ReactNode; className?: string; hideClose?: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
      <DialogPrimitive.Content
        className={cx(
          'fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-white/70 bg-bg p-6 shadow-lift data-[state=open]:animate-pop focus:outline-none',
          className,
        )}
      >
        {title ? <DialogPrimitive.Title className="font-display text-xl font-semibold text-ink">{title}</DialogPrimitive.Title> : null}
        {description ? <DialogPrimitive.Description className="mt-1.5 text-sm leading-relaxed text-muted">{description}</DialogPrimitive.Description> : null}
        <div className="mt-4">{children}</div>
        {!hideClose ? (
          <DialogPrimitive.Close className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-pink hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  danger,
  loading,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode | undefined;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean | undefined;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description} className="max-w-md">
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm} className={danger ? 'bg-danger text-white hover:bg-danger/90' : ''}>
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Switch */

export function Switch({ checked, onCheckedChange, disabled, id }: { checked: boolean; onCheckedChange: (checked: boolean) => void; disabled?: boolean; id?: string }) {
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={cx(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose/50 disabled:opacity-50',
        checked ? 'bg-rose' : 'bg-pink-deep',
      )}
    >
      <SwitchPrimitive.Thumb className={cx('block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200', checked ? 'translate-x-6' : 'translate-x-1')} />
    </SwitchPrimitive.Root>
  );
}

/* ------------------------------------------------------------------ Badges */

export function Badge({ children, tone = 'rose', className }: { children: ReactNode; tone?: 'rose' | 'lavender' | 'cream' | 'muted'; className?: string | undefined }) {
  const tones = {
    rose: 'bg-pink text-rose-ink',
    lavender: 'bg-lavender text-ink',
    cream: 'bg-cream text-ink',
    muted: 'bg-pink/50 text-muted',
  };
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold', tones[tone], className)}>{children}</span>;
}

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (value: T) => void; options: { value: T; label: string; count?: number }[]; className?: string }) {
  return (
    <div role="tablist" className={cx('inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-pink/70 p-1', className)}>
      {options.map((opt) => (
        <button
          key={opt.value}
          role="tab"
          aria-selected={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={cx(
            'whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-semibold transition',
            value === opt.value ? 'bg-white text-ink shadow-soft' : 'text-muted hover:text-ink',
          )}
        >
          {opt.label}
          {opt.count !== undefined ? <span className="ml-1.5 text-[12px] text-muted">{opt.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- Aspect ratio */

export function AspectRatio({ ratio = 1, className, children }: { ratio?: number; className?: string; children: ReactNode }) {
  return (
    <div style={{ paddingTop: `${(1 / ratio) * 100}%` }} className={cx('relative w-full', className)}>
      <div className="absolute inset-0">{children}</div>
    </div>
  );
}

