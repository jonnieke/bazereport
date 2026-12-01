import type { SettlementWorkspace } from '../types/settlement';
import { validateWorkspace } from './settlementValidation';
import { supabase, workspaceId } from './cloudClient';

let revision: number | null = null;
let blocked = false;
let savedPayload = '';
let accessRole: 'admin' | 'editor' | 'view_only' | null = null;

export function resetCloudStorageSession(): void {
  revision = null;
  blocked = false;
  savedPayload = '';
  accessRole = null;
}

function isBlockingSaveError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase();
  return (
    message.includes('another session') ||
    message.includes('revoked') ||
    message.includes('immutable') ||
    message.includes('cannot be removed') ||
    message.includes('access is required')
  );
}

export async function loadCloudWorkspace(): Promise<SettlementWorkspace> {
  if (!supabase) throw new Error('Cloud configuration is incomplete.');
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) throw new Error('Sign in is required to open this workspace.');
  const { data: membership, error: membershipError } = await supabase
    .from('baze_workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', user.id)
    .single();
  if (membershipError || !['admin', 'editor', 'view_only'].includes(membership?.role ?? '')) {
    throw new Error('Workspace membership or access role could not be verified. Ask an administrator to provision your account.');
  }
  accessRole = membership.role as 'admin' | 'editor' | 'view_only';
  const { data, error } = await supabase.from('baze_workspaces').select('payload,revision').eq('id', workspaceId).single();
  if (error) throw new Error(`Cloud workspace unavailable: ${error.message}`);
  validateWorkspace(data.payload);
  revision = data.revision;
  blocked = false;
  savedPayload = JSON.stringify(data.payload);
  return data.payload;
}

export async function saveCloudWorkspace(workspace: SettlementWorkspace): Promise<void> {
  if (accessRole !== 'admin' && accessRole !== 'editor') {
    throw new Error('This account has view-only access and cannot save changes.');
  }
  if (!supabase || revision === null || blocked) {
    throw new Error('Cloud saving is blocked. Back up unsaved work and reload before continuing.');
  }
  validateWorkspace(workspace);
  const serialized = JSON.stringify(workspace);
  if (serialized === savedPayload) return;
  try {
    const { data, error } = await supabase.rpc('baze_save_workspace', {
      workspace_id: workspaceId,
      expected_revision: revision,
      next_payload: workspace,
    });
    if (error || typeof data !== 'number') {
      throw new Error(error?.message ?? 'Another session changed the workspace. Back up your changes, reload, and reapply them.');
    }
    revision = data;
    savedPayload = serialized;
  } catch (error) {
    if (isBlockingSaveError(error)) {
      blocked = true;
    }
    throw error;
  }
}

export function getCloudWorkspaceAccessRole(): 'admin' | 'editor' | 'view_only' | null {
  return accessRole;
}
