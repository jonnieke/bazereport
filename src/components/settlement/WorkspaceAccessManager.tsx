import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase, workspaceId } from '../../services/cloudClient';
import { Empty, Panel } from './WorkspaceUI';

type AccessRole = 'admin' | 'editor' | 'view_only';
type AccessRow = { member_email: string; access_role: AccessRole; account_status: string };

const roleLabel = (role: AccessRole) => {
  if (role === 'admin') return 'Administrator';
  if (role === 'editor') return 'Editor';
  return 'View only';
};

export function WorkspaceAccessManager() {
  const [rows, setRows] = useState<AccessRow[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AccessRole>('view_only');
  const [password, setPassword] = useState('');
  const [provisionAccount, setProvisionAccount] = useState(false);
  const [removingEmail, setRemovingEmail] = useState('');
  const [editingEmail, setEditingEmail] = useState('');
  const [editingRole, setEditingRole] = useState<AccessRole>('view_only');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc('baze_list_workspace_access', {
      workspace_id: workspaceId,
    });
    if (error) throw error;
    setRows((data ?? []) as AccessRow[]);
  }, []);

  useEffect(() => {
    void refresh().catch(error => {
      setMessage(error.message ?? 'Could not load workspace access.');
    });
  }, [refresh]);

  async function provision(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;

    if (
      provisionAccount &&
      !window.confirm(
        `Create a new account for ${email.trim()} as ${roleLabel(role)}? The account will be confirmed and can sign in immediately. Existing accounts cannot have passwords overwritten here.`
      )
    ) {
      return;
    }

    setBusy(true);
    setMessage('');

    try {
      if (provisionAccount) {
        const { data: invokeData, error: accountError } = await supabase.functions.invoke('baze-admin-provision-user', {
          body: {
            email: email.trim(),
            password,
            access_role: role,
            workspace_id: workspaceId,
          },
        });
        if (accountError) {
          let detail = accountError.message;
          try {
            if ('context' in accountError && (accountError as { context?: unknown }).context instanceof Response) {
              const body = await ((accountError as { context: Response }).context).json();
              if (body?.error) detail = body.error;
            } else if (invokeData?.error) {
              detail = invokeData.error;
            }
          } catch {
            // retain fallback message
          }
          throw new Error(detail);
        }
      } else {
        const { error } = await supabase.rpc('baze_provision_workspace_access', {
          workspace_id: workspaceId,
          member_email: email.trim(),
          access_role: role,
        });
        if (error) throw error;
      }

      await refresh();
      setEmail('');
      setPassword('');
      setProvisionAccount(false);
      setMessage(
        provisionAccount
          ? 'Account is ready to sign in. Share the password with the user through your approved secure channel.'
          : 'Workspace access saved. The selected role applies to this email address.'
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not finish account setup.');
    } finally {
      setBusy(false);
    }
  }

  async function removeAccess(row: AccessRow) {
    if (
      !supabase ||
      !window.confirm(
        `Remove ${row.member_email} from this Baze workspace? They will lose access to Baze, but their Supabase login will not be deleted.`
      )
    ) {
      return;
    }

    setBusy(true);
    setRemovingEmail(row.member_email);
    setMessage('');

    try {
      const { error } = await supabase.rpc('baze_remove_workspace_access', {
        workspace_id: workspaceId,
        member_email: row.member_email,
      });
      if (error) throw error;

      await refresh();
      if (email.trim().toLowerCase() === row.member_email) {
        setEmail('');
        setPassword('');
        setProvisionAccount(false);
      }
      setMessage(`Removed ${row.member_email} from this workspace.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not remove workspace access.');
    } finally {
      setBusy(false);
      setRemovingEmail('');
    }
  }

  async function saveRole(row: AccessRow) {
    if (!supabase) return;

    if (
      row.access_role === 'admin' &&
      editingRole !== 'admin' &&
      !window.confirm(
        `Change ${row.member_email} from Administrator to ${roleLabel(editingRole)}? They will lose permission to manage workspace access.`
      )
    ) {
      return;
    }

    setBusy(true);
    setMessage('');

    try {
      const { error } = await supabase.rpc('baze_provision_workspace_access', {
        workspace_id: workspaceId,
        member_email: row.member_email,
        access_role: editingRole,
      });
      if (error) throw error;

      await refresh();
      setEditingEmail('');
      setMessage(`Updated ${row.member_email} to ${roleLabel(editingRole)}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update the role.');
    } finally {
      setBusy(false);
    }
  }

  function editRole(row: AccessRow) {
    setEditingEmail(row.member_email);
    setEditingRole(row.access_role);
    setMessage('');
  }

  return (
    <div className="stack">
      {message && (
        <div
          className={`alert ${
            message.toLowerCase().includes('could not') ||
            message.toLowerCase().includes('error') ||
            message.toLowerCase().includes('failed') ||
            message.toLowerCase().includes('required')
              ? 'error'
              : 'success'
          }`}
          role="status"
        >
          <span>{message}</span>
          <button type="button" className="text-button" onClick={() => setMessage('')}>
            Dismiss
          </button>
        </div>
      )}
      <Panel title="Workspace access" eyebrow="ADMINISTRATION">
        <p className="panel-description">
          Administrators can manage accounts and roles. Editors can update reports, providers,
          titles, revenues, and payment records, but cannot open Workspace access or manage
          accounts. View-only accounts can read and export reports, but cannot change workspace
          data. You can save access for an existing user, or create an account directly with a
          password so there is no invitation link to expire.
        </p>

        <form className="form-stack" onSubmit={provision}>
          <div className="inline-form">
            <label>
              Work email
              <input
                type="email"
                required
                value={email}
                onChange={event => setEmail(event.target.value)}
                placeholder="name@company.com"
              />
            </label>
            <label>
              Access role
              <select
                value={role}
                onChange={event => setRole(event.target.value as AccessRole)}
              >
                <option value="view_only">View only</option>
                <option value="editor">Editor</option>
                <option value="admin">Administrator</option>
              </select>
            </label>
          </div>

          <label className="check-label">
            <input
              type="checkbox"
              checked={provisionAccount}
              onChange={event => setProvisionAccount(event.target.checked)}
            />
            Create a new account now with an initial password (for users without an existing login)
          </label>

          {provisionAccount && (
            <>
              <label>
                Initial password
                <input
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                />
              </label>
              <p className="muted">
                Use at least 12 characters. Only new accounts can be created here; existing accounts
                keep their own password and only need their access role saved. Share the initial
                password with the new user through your approved secure channel.
              </p>
            </>
          )}

          <button
            type="submit"
            className="button primary"
            disabled={busy || (provisionAccount && password.length < 12)}
          >
            {busy
              ? 'Saving…'
              : provisionAccount
              ? 'Create account and save role'
              : 'Save access role'}
          </button>
        </form>

        {message && (
          <p role="status" className="panel-description">
            {message}
          </p>
        )}
      </Panel>

      <Panel title="Provisioned accounts" eyebrow={`${rows.length} email addresses`}>
        <p className="panel-description">
          “Account needed” means this email has Baze access provisioned but no Supabase login yet.
          Use the row actions to change someone’s Baze role or remove their workspace access.
          Removing access does not delete their Supabase login.
        </p>

        {rows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Account</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.member_email}>
                    <td>{row.member_email}</td>
                    <td>
                      {editingEmail === row.member_email ? (
                        <select
                          aria-label={`Role for ${row.member_email}`}
                          value={editingRole}
                          onChange={event => setEditingRole(event.target.value as AccessRole)}
                        >
                          <option value="view_only">View only</option>
                          <option value="editor">Editor</option>
                          <option value="admin">Administrator</option>
                        </select>
                      ) : (
                        roleLabel(row.access_role)
                      )}
                    </td>
                    <td>
                      {row.account_status === 'Invitation needed'
                        ? 'Account needed'
                        : row.account_status}
                    </td>
                    <td>
                      <div className="inline-form">
                        {editingEmail === row.member_email ? (
                          <>
                            <button
                              type="button"
                              className="button primary"
                              disabled={busy}
                              onClick={() => void saveRole(row)}
                            >
                              Save role
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy}
                              onClick={() => setEditingEmail('')}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="button secondary"
                            disabled={busy}
                            onClick={() => editRole(row)}
                          >
                            Change role
                          </button>
                        )}
                        <button
                          type="button"
                          className="button danger"
                          disabled={busy}
                          onClick={() => void removeAccess(row)}
                        >
                          {removingEmail === row.member_email ? 'Removing…' : 'Remove access'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No access provisions yet.</Empty>
        )}
      </Panel>
    </div>
  );
}
