import type { SettlementWorkspace } from '../types/settlement';
import { validateWorkspace } from './settlementValidation';
import { supabase, workspaceId } from './cloudClient';
let revision: number | null = null;
let blocked = false;
let savedPayload = '';
export async function loadCloudWorkspace(): Promise<SettlementWorkspace> {
  if (!supabase) throw new Error('Cloud configuration is incomplete.');
  const { data, error } = await supabase.from('baze_workspaces').select('payload,revision').eq('id',workspaceId).single();
  if (error) throw new Error(`Cloud workspace unavailable: ${error.message}`);
  validateWorkspace(data.payload); revision = data.revision; blocked = false; savedPayload = JSON.stringify(data.payload);
  return data.payload;
}
export async function saveCloudWorkspace(workspace: SettlementWorkspace): Promise<void> {
  if (!supabase || revision === null || blocked) throw new Error('Cloud saving is blocked. Back up unsaved work and reload before continuing.');
  validateWorkspace(workspace);
  const serialized = JSON.stringify(workspace);
  if (serialized === savedPayload) return;
  try {
    const { data, error } = await supabase.rpc('baze_save_workspace',{ workspace_id:workspaceId, expected_revision:revision, next_payload:workspace });
    if (error || typeof data !== 'number') throw new Error(error?.message ?? 'Another session changed the workspace. Back up your changes, reload, and reapply them.');
    revision = data;
    savedPayload = serialized;
  } catch (error) {
    blocked = true;
    throw error;
  }
}
