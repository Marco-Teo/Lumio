import { z } from 'zod';

export const votingOverviewSchema = z
  .object({
    editionVersion: z.number().int().positive(),
    editionStatus: z.enum(['draft', 'published', 'archived']),
    configuredMethod: z.string().nullable(),
    manifestMethod: z.string().nullable(),
    compatible: z.boolean(),
    manifestFrozen: z.boolean(),
    released: z.boolean(),
    rulesId: z.uuid().nullable(),
    contract: z.literal('score-1-5-v1').nullable(),
    confirmedAt: z.iso.datetime({ offset: true }).nullable(),
    activatedAt: z.iso.datetime({ offset: true }).nullable(),
    calendarState: z.enum([
      'missing',
      'upcoming',
      'open',
      'closed',
      'concluded',
      'finalized',
    ]),
    startsAt: z.iso.datetime({ offset: true }).nullable(),
    endsAt: z.iso.datetime({ offset: true }).nullable(),
    timeZone: z.string().nullable(),
    observedAt: z.iso.datetime({ offset: true }),
    canConfirm: z.boolean(),
    canActivate: z.boolean(),
  })
  .strict();
export type VotingOverview = z.infer<typeof votingOverviewSchema>;
export const confirmVotingInput = z
  .object({
    editionVersion: z.number().int().positive(),
    contract: z.literal('score-1-5-v1'),
  })
  .strict();
export const activateVotingInput = z
  .object({
    editionVersion: z.number().int().positive(),
    rulesId: z.uuid(),
  })
  .strict();
export function votingMethodLabel(method: string | null) {
  const labels: Record<string, string> = {
    '1-5': 'Punteggio 1–5',
    '1-10': 'Punteggio 1–10',
    'yes-no': 'Sì / No',
    admission: 'Admission della giuria',
    shortlist: 'Shortlist',
    ranking: 'Ranking',
  };
  return method === null
    ? 'Non configurato'
    : (labels[method] ?? 'Metodo non supportato');
}
export const votingCalendarLabels: Record<
  VotingOverview['calendarState'],
  string
> = {
  missing: 'Calendario non configurato',
  upcoming: 'Votazione non ancora aperta',
  open: 'Finestra temporale aperta',
  closed: 'Finestra terminata',
  concluded: 'Giuria conclusa',
  finalized: 'Edizione finalizzata',
};
