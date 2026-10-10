import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { cloudConfigured, supabase } from './services/cloudClient';
import SettlementApp from './SettlementApp';

export default function CloudEntry() {
  const [session,setSession] = useState<Session|null>(null);
  const [ready,setReady] = useState(false); const [email,setEmail] = useState('');
  const [message,setMessage] = useState(''); const [busy,setBusy] = useState(false);
  useEffect(()=>{
    if (!supabase) { setReady(true); return; }
    let active=true;
    supabase.auth.getSession().then(({data,error})=>{if(active){setSession(data.session);setReady(true);if(error)setMessage(error.message);}}).catch(()=>{if(active){setReady(true);setMessage('Could not check your session. Please try signing in again.');}});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>{if(active){setSession(next);setReady(true);}});
    return()=>{active=false;subscription.unsubscribe();};
  },[]);
  if (!ready) return <div className="loading-screen"><h1>Checking sign-in…</h1></div>;
  if (session) return <><div className="cloud-session"><span>Signed in as {session.user.email}</span><button className="text-button" onClick={()=>{if(window.confirm('Check that changes are saved, or download a backup before signing out. Sign out now?'))void supabase!.auth.signOut().then(({error})=>{if(error)setMessage(error.message);});}}>Sign out</button>{message&&<span role="alert">{message}</span>}</div><SettlementApp key={session.user.id}/></>;
  return <main className="cloud-login"><div className="panel"><div className="panel-heading"><div><span className="eyebrow">BAZE PROVIDER WORKSPACE</span><h1>Sign in to your workspace</h1></div></div>{!cloudConfigured?<p className="panel-description" role="alert">Cloud setup is pending. The deployment needs its Supabase URL, publishable key and workspace ID. Provider data is not included in this site.</p>:<form className="form-stack" onSubmit={async e=>{e.preventDefault();setBusy(true);setMessage('');try{const {error}=await supabase!.auth.signInWithOtp({email:email.trim(),options:{shouldCreateUser:false,emailRedirectTo:window.location.origin}});setMessage(error?error.message:'Check your email for a sign-in link. Use this browser to open it.');}catch{setMessage('Could not request sign-in. Please try again.');}finally{setBusy(false);}}}><p className="muted">Access is limited to invited team members.</p><label>Work email<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><button className="button primary" disabled={busy}>{busy?'Sending…':'Email sign-in link'}</button>{message&&<p role="status">{message}</p>}</form>}</div></main>;
}
