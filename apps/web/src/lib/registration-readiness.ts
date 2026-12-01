import { z } from 'zod';

const photoState = z.enum([
  'pending',
  'ready',
  'failed',
  'rejected',
  'missing_revision',
  'missing_processing',
]);
export const readinessObservationSchema = z
  .object({
    observedAt: z.iso.datetime({ offset: true }),
    organizationActive: z.boolean(),
    editionPublished: z.boolean(),
    editionVersionMatches: z.boolean(),
    window: z.enum(['unconfigured', 'upcoming', 'open', 'closed']),
    contentToken: z.string().regex(/^[a-f0-9]{64}$/),
    works: z.array(
      z
        .object({
          id: z.string(),
          sectionCode: z.string(),
          title: z.string(),
          technicalReady: z.boolean(),
          photos: z.array(
            z
              .object({
                position: z.number().int().positive(),
                status: photoState,
              })
              .strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict();

export type ReadinessObservation = z.infer<typeof readinessObservationSchema>;

// Explains the authoritative SQL result; never revalidates image bytes or
// reimplements the jury's section/photo-count eligibility predicate.
export function readinessProblems(
  observation: ReadinessObservation,
  profileComplete: boolean,
  free: boolean,
) {
  const problems: Array<{
    code: string;
    message: string;
    entryId?: string;
    position?: number;
  }> = [];
  const add = (code: string, message: string) =>
    problems.push({ code, message });
  if (!profileComplete)
    add(
      'profile_incomplete',
      'Completa nome, cognome e paese nei dati dell’iscrizione.',
    );
  if (!observation.works.length)
    add('no_active_work', 'Aggiungi almeno un’opera attiva.');
  if (!free)
    add(
      'unsupported_payment_mode',
      'Questo riepilogo prepara soltanto l’invio delle iscrizioni gratuite.',
    );
  if (!observation.organizationActive)
    add('organization_suspended', 'L’organizzazione non è attiva.');
  if (!observation.editionPublished)
    add('edition_unavailable', 'L’edizione non è pubblicata o è archiviata.');
  if (!observation.editionVersionMatches)
    add(
      'edition_version_changed',
      'La versione dell’edizione non corrisponde all’iscrizione.',
    );
  if (observation.window !== 'open')
    add(
      `registration_${observation.window}`,
      'La finestra delle iscrizioni non è aperta.',
    );
  const messages = {
    pending: 'Attendi il completamento della verifica tecnica.',
    failed: 'L’elaborazione non è riuscita: verifica la fotografia.',
    rejected: 'La fotografia non supera i controlli tecnici.',
    missing_revision: 'Manca la revisione corrente della fotografia.',
    missing_processing:
      'La verifica tecnica della fotografia non è disponibile.',
  } as const;
  for (const work of observation.works) {
    if (!work.technicalReady)
      problems.push({
        code: 'work_incomplete',
        entryId: work.id,
        message:
          'L’opera non soddisfa ancora i requisiti tecnici della propria sezione.',
      });
    for (const photo of work.photos) {
      if (photo.status !== 'ready')
        problems.push({
          code: `photo_${photo.status}`,
          entryId: work.id,
          position: photo.position,
          message: messages[photo.status],
        });
    }
  }
  return problems;
}
