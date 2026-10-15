import type { SettlementWorkspace } from '../types/settlement';
import { isOnfon, ONFON_ID } from './revenueSummary.ts';

// Provider creation never implies ownership of existing or future content.
export function onboardOnfon(w: SettlementWorkspace, at: string) {
  const existing = w.providers.find(isOnfon);
  const provider = {
    ...(existing ?? { id: ONFON_ID, email: '', paymentDetails: '' }),
    name: 'Onfon Media',
    sharePct: 60,
    deletedAt: null,
  };

  return {
    workspace: {
      ...w,
      providers: [...w.providers.filter(p => p.id !== provider.id), provider],
      events: [
        {
          id: 'onfon-onboarding-20261011',
          at,
          message: 'Added Onfon Media at the standard 60% content-provider share. Content ownership requires manual assignment.',
        },
        ...w.events,
      ],
    } as SettlementWorkspace,
  };
}
