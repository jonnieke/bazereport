import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { cloudConfigured, supabase } from './services/cloudClient';
import SettlementApp from './SettlementApp';

export default function CloudEntry() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [setup, setSetup] = useState(() => new URLSearchParams(window.location.search).get('setup') === 'password');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supabase) { setReady(true); return; }
    let active = true;
    const setupToken = new URLSearchParams(window.location.hash.slice(1)).get('baze_setup');
    if (setupToken) {
      setSetup(true);
      window.history.replaceState(null, '', window.location.pathname + '?setup=password');
    }
    const initialSession = setupToken
      ? supabase.auth.verifyOtp({ token_hash: setupToken, type: 'magiclink' })
      : supabase.auth.getSession();
    initialSession.then(({ data, error }) => {
      if (active) { setSession(data.session); setReady(true); if (error) setMessage(error.message); }
    }).catch(() => { if (active) { setReady(true); setMessage('Could not check your session. Please try signing in again.'); } });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      if (active) { setSession(next); setReady(true); if (event === 'PASSWORD_RECOVERY') setSetup(true); }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      if (session && setup) {
        if (password !== confirmation) throw new Error('The passwords do not match.');
        const { error } = await supabase!.auth.updateUser({ password });
        if (error) throw error;
        setPassword(''); setConfirmation(''); setSetup(false);
        window.history.replaceState(null, '', window.location.pathname);
      } else {
        const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        setPassword('');
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Sign-in failed. Please try again.'); }
    finally { setBusy(false); }
  }

  if (!ready) return <div className="loading-screen"><h1>Checking sign-in…</h1></div>;
  if (session && !setup) return <>
    <div className="cloud-session"><span>Signed in as {session.user.email}</span>
      <button className="text-button" onClick={() => { setMessage(''); setSetup(true); }}>Change password</button>
      <button className="text-button" onClick={() => {
        if (window.confirm('Check that changes are saved, or download a backup before signing out. Sign out now?')) {
          void supabase!.auth.signOut().then(({ error }) => { if (error) setMessage(error.message); }).catch(() => setMessage('Could not sign out. Please try again.'));
        }
      }}>Sign out</button>{message && <span role="alert">{message}</span>}
    </div><SettlementApp key={session.user.id} />
  </>;
  return <main className="cloud-login"><div className="panel"><div className="panel-heading"><div>
    <span className="eyebrow">BAZE PROVIDER WORKSPACE</span><h1>{session && setup ? 'Set your workspace password' : 'Sign in to your workspace'}</h1>
  </div></div>{!cloudConfigured ? <p className="panel-description" role="alert">Cloud setup is pending. The deployment needs its Supabase URL, publishable key and workspace ID. Provider data is not included in this site.</p> :
    <form className="form-stack" onSubmit={submit}>
      <p className="muted">{session && setup ? `Choose a password for ${session.user.email}. Use it to sign in on any machine.` : 'Access is limited to invited team members. For first access or password recovery, ask your workspace administrator for a setup link.'}</p>
      {!session && <label>Work email<input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></label>}
      <label>{session ? 'New password' : 'Password'}<input type="password" required minLength={session ? 12 : undefined} autoComplete={session ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>
      {session && <><p className="muted">Use at least 12 characters.</p><label>Confirm password<input type="password" required minLength={12} autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label></>}
      <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : session ? 'Save password and open workspace' : 'Sign in'}</button>
      {session && <button type="button" className="text-button" disabled={busy} onClick={() => { setSetup(false); setPassword(''); setConfirmation(''); window.history.replaceState(null, '', window.location.pathname); }}>Cancel</button>}
      {message && <p role="alert">{message}</p>}
    </form>}
  </div></main>;
}
