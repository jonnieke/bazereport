import type { SettlementWorkspace } from '../types/settlement';
const DB_NAME = 'baze-provider-reconciliation-v1';
function openDatabase(): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const r = indexedDB.open(DB_NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore('workspace'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
export async function loadWorkspace(): Promise<SettlementWorkspace | null> {
  if (__BAZE_CLOUD__) return (await import('./cloudStorage')).loadCloudWorkspace();
  const db = await openDatabase();
  return new Promise((resolve, reject) => { const t = db.transaction('workspace', 'readonly'); const r = t.objectStore('workspace').get('current'); r.onsuccess = () => resolve(r.result ?? null); r.onerror = () => reject(r.error); t.oncomplete = () => db.close(); });
}
export async function saveWorkspace(workspace: SettlementWorkspace): Promise<void> {
  if (__BAZE_CLOUD__) return (await import('./cloudStorage')).saveCloudWorkspace(workspace);
  const db = await openDatabase();
  return new Promise((resolve, reject) => { const t = db.transaction('workspace', 'readwrite'); t.objectStore('workspace').put(workspace, 'current'); t.oncomplete = () => { db.close(); resolve(); }; t.onerror = () => { db.close(); reject(t.error); }; t.onabort = () => { db.close(); reject(t.error); }; });
}
export async function getWorkspaceAccessRole(): Promise<'admin' | 'view_only'> {
  if (__BAZE_CLOUD__) return (await import('./cloudStorage')).getCloudWorkspaceAccessRole() ?? 'view_only';
  return 'admin';
}
