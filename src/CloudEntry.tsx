import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EmailOtpType, Session } from '@supabase/supabase-js';
import { cloudConfigured, supabase } from './services/cloudClient';
import { resetCloudStorageSession } from './services/cloudStorage';
import SettlementApp from './SettlementApp';

const emailOtpTypes: EmailOtpType[] = [
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
];

function isPasswordSetupCallback() {
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  return (
    search.get('setup') === 'password' ||
    search.has('code') ||
    [search.get('type'), hash.get('type')].some(
      (type) => type === 'invite' || type === 'recovery'
    )
  );
}

export default function CloudEntry() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [setup, setSetup] = useState(isPasswordSetupCallback);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const previousUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return;
    }

    let active = true;
    const search = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const setupToken = hash.get('baze_setup');
    const tokenHash = search.get('token_hash');
    const otpType = search.get('type');

    let initialSession;
    if (setupToken) {
      setSetup(true);
      window.history.replaceState(null, '', window.location.pathname + '?setup=password');
      initialSession = supabase.auth.verifyOtp({ token_hash: setupToken, type: 'magiclink' });
    } else if (tokenHash && otpType && emailOtpTypes.includes(otpType as EmailOtpType)) {
      setSetup(otpType === 'invite' || otpType === 'recovery');
      window.history.replaceState(
        null,
        '',
        window.location.pathname +
          (otpType === 'invite' || otpType === 'recovery' ? '?setup=password' : '')
      );
      initialSession = supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: otpType as EmailOtpType,
      });
    } else {
      initialSession = supabase.auth.getSession();
    }

    initialSession
      .then(({ data, error }) => {
        if (active) {
          previousUserIdRef.current = data.session?.user?.id ?? null;
          setSession(data.session);
          setReady(true);
          if (error) setMessage(error.message);
        }
      })
      .catch(() => {
        if (active) {
          setReady(true);
          setMessage('Could not check your session. Please try signing in again.');
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, next) => {
      if (active) {
        const nextUserId = next?.user?.id ?? null;
        if (
          event === 'SIGNED_OUT' ||
          next === null ||
          (previousUserIdRef.current && previousUserIdRef.current !== nextUserId)
        ) {
          resetCloudStorageSession();
        }
        previousUserIdRef.current = nextUserId;
        setSession(next);
        setReady(true);
        if (event === 'PASSWORD_RECOVERY') setSetup(true);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');

    try {
      if (session && setup) {
        if (password !== confirmation) {
          throw new Error('The passwords do not match.');
        }
        const { error } = await supabase!.auth.updateUser({ password });
        if (error) throw error;
        setPassword('');
        setConfirmation('');
        setSetup(false);
        window.history.replaceState(null, '', window.location.pathname);
      } else {
        const { error } = await supabase!.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        setPassword('');
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Sign-in failed. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendPasswordSetup() {
    setMessage('');
    if (!email.trim()) {
      setMessage('Enter your work email first.');
      return;
    }
    setBusy(true);

    try {
      const redirectTo = new URL(
        `${window.location.pathname}?setup=password`,
        window.location.origin
      ).toString();
      const { error } = await supabase!.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });
      if (error) throw error;
      setMessage(
        'If this email has a Baze account, Supabase will send a password setup link. Check your inbox.'
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Could not request a password setup link. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <div className="loading-screen">
        <h1>Checking sign-in…</h1>
      </div>
    );
  }

  if (session && !setup) {
    return (
      <>
        <div className="cloud-session">
          <span>Signed in as {session.user.email}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setMessage('');
              setSetup(true);
            }}
          >
            Change password
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              if (
                window.confirm(
                  'Check that changes are saved, or download a backup before signing out. Sign out now?'
                )
              ) {
                void supabase!.auth
                  .signOut()
                  .then(({ error }) => {
                    if (error) setMessage(error.message);
                  })
                  .catch(() => setMessage('Could not sign out. Please try again.'));
              }
            }}
          >
            Sign out
          </button>
          {message && <span role="alert">{message}</span>}
        </div>
        <SettlementApp key={session.user.id} />
      </>
    );
  }

  return (
    <main className="cloud-login">
      <div className="panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">BAZE PROVIDER WORKSPACE</span>
            <h1>
              {session && setup
                ? 'Set your workspace password'
                : 'Sign in to your workspace'}
            </h1>
          </div>
        </div>

        {!cloudConfigured ? (
          <p className="panel-description" role="alert">
            Cloud setup is pending. The deployment needs its Supabase URL, publishable key
            and workspace ID. Provider data is not included in this site.
          </p>
        ) : (
          <form className="form-stack" onSubmit={submit}>
            <p className="muted">
              {session && setup
                ? `Choose a password for ${session.user.email}. Use it to sign in on any machine.`
                : 'Access is limited to invited team members. Use the invitation link to set your password, or request a password setup link below.'}
            </p>

            {!session && (
              <label>
                Work email
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}

            <label>
              {session ? 'New password' : 'Password'}
              <input
                type="password"
                required
                minLength={session ? 12 : undefined}
                autoComplete={session ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>

            {session && (
              <>
                <p className="muted">Use at least 12 characters.</p>
                <label>
                  Confirm password
                  <input
                    type="password"
                    required
                    minLength={12}
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                  />
                </label>
              </>
            )}

            <button className="button primary" disabled={busy}>
              {busy
                ? 'Please wait…'
                : session
                ? 'Save password and open workspace'
                : 'Sign in'}
            </button>

            {!session && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => void sendPasswordSetup()}
              >
                {busy ? 'Please wait…' : 'Set or reset password'}
              </button>
            )}

            {session && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setSetup(false);
                  setPassword('');
                  setConfirmation('');
                  window.history.replaceState(null, '', window.location.pathname);
                }}
              >
                Cancel
              </button>
            )}

            {message && <p role="alert">{message}</p>}
          </form>
        )}
      </div>
    </main>
  );
}
