import type { SettlementWorkspace } from '../types/settlement';

const DB_NAME = 'baze-provider-reconciliation-v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('workspace');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadWorkspace(): Promise<SettlementWorkspace | null> {
  if (__BAZE_CLOUD__) {
    const { loadCloudWorkspace } = await import('./cloudStorage');
    return loadCloudWorkspace();
  }

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('workspace', 'readonly');
    const request = tx.objectStore('workspace').get('current');
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

export async function saveWorkspace(workspace: SettlementWorkspace): Promise<void> {
  if (__BAZE_CLOUD__) {
    const { saveCloudWorkspace } = await import('./cloudStorage');
    return saveCloudWorkspace(workspace);
  }

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('workspace', 'readwrite');
    tx.objectStore('workspace').put(workspace, 'current');
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function getWorkspaceAccessRole(): Promise<'admin' | 'editor' | 'view_only'> {
  if (__BAZE_CLOUD__) {
    const { getCloudWorkspaceAccessRole } = await import('./cloudStorage');
    return getCloudWorkspaceAccessRole() ?? 'view_only';
  }
  return 'admin';
}

