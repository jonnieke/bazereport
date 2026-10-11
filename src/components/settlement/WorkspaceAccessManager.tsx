import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase, workspaceId } from '../../services/cloudClient';
import { Empty, Panel } from './WorkspaceUI';

type AccessRow = { member_email: string; access_role: 'admin' | 'view_only'; account_status: string };

export function WorkspaceAccessManager() {
  const [rows, setRows] = useState<AccessRow[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'view_only'>('view_only');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc('baze_list_workspace_access', { workspace_id: workspaceId });
    if (error) throw error;
    setRows((data ?? []) as AccessRow[]);
  }, []);
  useEffect(() => { void refresh().catch(error => setMessage(error.message ?? 'Could not load workspace access.')); }, [refresh]);

  async function provision(event: FormEvent) {
    event.preventDefault(); if (!supabase) return;
    setBusy(true); setMessage('');
    try {
      const { error } = await supabase.rpc('baze_provision_workspace_access', { workspace_id: workspaceId, member_email: email.trim(), access_role: role });
      if (error) throw error;
      await refresh(); setEmail(''); setMessage('Access role saved. If this account is not active yet, invite this email from Supabase Authentication.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save workspace access.'); }
    finally { setBusy(false); }
  }

  return <div className="stack"><Panel title="Workspace access" eyebrow="ADMINISTRATION"><p className="panel-description">Provision administrators or view-only reviewers by work email. View-only accounts can read and export reports, but cannot change source data, provider details, revenue, or payment records. Saving a role does not create an account or send an invitation.</p><form className="inline-form" onSubmit={provision}><label>Work email<input type="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="name@company.com"/></label><label>Access role<select value={role} onChange={event => setRole(event.target.value as 'admin' | 'view_only')}><option value="view_only">View only</option><option value="admin">Administrator</option></select></label><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save access'}</button></form>{message && <p role="status" className="panel-description">{message}</p>}</Panel><Panel title="Provisioned accounts" eyebrow={`${rows.length} email addresses`}><p className="panel-description">An active account is linked to this workspace. “Invitation needed” means this address is authorized but has not accepted a Supabase sign-in invite yet.</p>{rows.length ? <div className="table-scroll"><table><thead><tr><th>Email</th><th>Role</th><th>Account</th></tr></thead><tbody>{rows.map(row => <tr key={row.member_email}><td>{row.member_email}</td><td>{row.access_role === 'admin' ? 'Administrator' : 'View only'}</td><td>{row.account_status}</td></tr>)}</tbody></table></div> : <Empty>No access provisions yet.</Empty>}</Panel></div>;
}
