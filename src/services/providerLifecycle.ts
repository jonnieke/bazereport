import type { SettlementWorkspace } from '../types/settlement';
import { catalogWithDiscoveredTitles } from './settlementEngine.ts';

export function deleteProviderAccount(
  w: SettlementWorkspace,
  id: string,
  at: string
): SettlementWorkspace {
  const provider = w.providers.find(p => p.id === id);
  if (!provider || provider.deletedAt) throw new Error('This provider is no longer active.');

  const catalog = catalogWithDiscoveredTitles(w);
  const deletedAssignments = catalog
    .filter(t => t.providerId === id)
    .map(t => ({ titleId: t.id, sharePct: t.sharePct }));

  return {
    ...w,
    providers: w.providers.map(p =>
      p.id === id ? { ...p, deletedAt: at, deletedAssignments } : p
    ),
    titles: catalog.map(t =>
      t.providerId === id ? { ...t, providerId: null, sharePct: null } : t
    ),
  };
}

export function restoreProviderAccount(
  w: SettlementWorkspace,
  id: string
): SettlementWorkspace {
  const provider = w.providers.find(p => p.id === id);
  if (!provider?.deletedAt) throw new Error('This provider is not deleted.');

  const links = new Map((provider.deletedAssignments ?? []).map(a => [a.titleId, a]));

  return {
    ...w,
    providers: w.providers.map(p =>
      p.id === id ? { ...p, deletedAt: null, deletedAssignments: [] } : p
    ),
    titles: w.titles.map(t =>
      links.has(t.id) && t.providerId === null && t.sharePct === null
        ? { ...t, providerId: id, sharePct: links.get(t.id)!.sharePct }
        : t
    ),
  };
}
