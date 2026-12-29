import { useState, type FormEvent } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { supabase } from '../legacy/lib/supabase';

export const Route = createFileRoute('/auth')({
  component: UsernameSignInPage,
});

const INTERNAL_DOMAIN = '@members.ourlittlespace.invalid';
const USERNAME_RE = /^[a-z0-9_]{3,24}$/;

function toInternalEmail(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;

  // Accept the full internal email if the member pasted it.
  if (value.endsWith(INTERNAL_DOMAIN)) {
    const name = value.slice(0, -INTERNAL_DOMAIN.length);
    return USERNAME_RE.test(name) ? value : null;
  }

  // Otherwise treat the input as a bare username.
  return USERNAME_RE.test(value) ? `${value}${INTERNAL_DOMAIN}` : null;
}

function UsernameSignInPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const internalEmail = toInternalEmail(username);

    if (!internalEmail || !password) {
      setError('Enter your username and password.');
      return;
    }

    setBusy(true);

    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: internalEmail,
        password,
      });

      if (signInError) {
        const code = (signInError as { code?: string }).code ?? '';
        const message = signInError.message ?? '';

        if (code === 'user_banned' || /banned/i.test(message)) {
          setError('This account has been disabled. Contact the owner.');
        } else if (
          code === 'over_request_rate_limit' ||
          /rate limit/i.test(message)
        ) {
          setError('Too many attempts. Please wait a few minutes and try again.');
        } else {
          setError('That username and password combination does not match.');
        }

        setBusy(false);
        return;
      }

      // signInWithPassword already persisted the session; reload so the
      // router guard sees it on /chat.
      window.location.replace('/chat');
    } catch (err) {
      console.error(err);
      setError('Sign in is unavailable right now. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#fff9f8',
        color: '#3a3038',
        padding: '24px',
        fontFamily: 'Georgia, "Times New Roman", serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          background: '#ffffff',
          border: '1px solid #e6d5d9',
          borderRadius: '24px',
          padding: '32px 28px',
          boxShadow: '0 10px 30px rgba(58, 48, 56, 0.06)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <p
            style={{
              margin: 0,
              fontSize: '13px',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#6b5e68',
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            Our Little Space ♡
          </p>
          <h1
            style={{
              margin: '10px 0 8px',
              fontSize: '30px',
              lineHeight: 1.2,
              color: '#3a3038',
            }}
          >
            Welcome back
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: '15px',
              lineHeight: 1.5,
              color: '#6b5e68',
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            Sign in with the username and password you were given.
          </p>
        </div>

        <form onSubmit={submit} noValidate style={{ display: 'grid', gap: '16px' }}>
          <div>
            <label
              htmlFor="username"
              style={{
                display: 'block',
                marginBottom: '6px',
                fontSize: '14px',
                fontWeight: 600,
                color: '#3a3038',
                fontFamily: 'system-ui, sans-serif',
              }}
            >
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Your username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '12px 14px',
                borderRadius: '14px',
                border: '1px solid #d8c1c8',
                background: '#fffdfd',
                color: '#33292f',
                fontSize: '16px',
                fontFamily: 'system-ui, sans-serif',
                outline: 'none',
              }}
            />
          </div>

          <div>
            <label
              htmlFor="password"
              style={{
                display: 'block',
                marginBottom: '6px',
                fontSize: '14px',
                fontWeight: 600,
                color: '#3a3038',
                fontFamily: 'system-ui, sans-serif',
              }}
            >
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                autoComplete="current-password"
                required
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '12px 74px 12px 14px',
                  borderRadius: '14px',
                  border: '1px solid #d8c1c8',
                  background: '#fffdfd',
                  color: '#33292f',
                  fontSize: '16px',
                  fontFamily: 'system-ui, sans-serif',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  border: 'none',
                  background: '#f6e4e8',
                  color: '#4f424c',
                  borderRadius: '999px',
                  padding: '6px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'system-ui, sans-serif',
                }}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              style={{
                background: '#fbe9eb',
                color: '#9f2d3c',
                border: '1px solid #efc6cb',
                borderRadius: '12px',
                padding: '10px 14px',
                fontSize: '14px',
                lineHeight: 1.5,
                fontFamily: 'system-ui, sans-serif',
              }}
            >
              {error}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            style={{
              marginTop: '4px',
              width: '100%',
              padding: '13px 18px',
              borderRadius: '999px',
              border: 'none',
              background: busy ? '#e7c7cf' : '#c96f82',
              color: '#ffffff',
              fontSize: '16px',
              fontWeight: 600,
              cursor: busy ? 'default' : 'pointer',
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p
          style={{
            margin: '20px 0 0',
            textAlign: 'center',
            fontSize: '13px',
            lineHeight: 1.5,
            color: '#6b5e68',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          Accounts are created by the owner. Ask the owner if you need a password reset.
        </p>
      </div>
    </div>
  );
}
