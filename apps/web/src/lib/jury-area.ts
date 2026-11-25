import { z } from 'zod';

export const juryAssignmentsSchema = z.array(
  z
    .object({
      editionId: z.uuid(),
      editionName: z.string(),
      sectionCode: z.string(),
      sectionName: z.string(),
      status: z.enum([
        'available',
        'unavailable',
        'preparing',
        'unreleased',
        'upcoming',
        'closed',
      ]),
      startsAt: z.string().nullable(),
      endsAt: z.string().nullable(),
      timeZone: z.string().nullable(),
    })
    .strict(),
);
export const juryListingSchema = z
  .object({
    items: z.array(
      z
        .object({
          code: z.uuidv4(),
          photos: z.array(
            z
              .object({
                position: z.number().int().positive(),
                assetId: z.uuid(),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
    next: z.uuidv4().nullable(),
  })
  .strict();
export type JuryAssignment = z.infer<typeof juryAssignmentsSchema>[number];
export type JuryWork = z.infer<typeof juryListingSchema>['items'][number];
export const juryStatusLabels: Record<JuryAssignment['status'], string> = {
  available: 'Consultazione disponibile',
  unavailable: 'Consultazione non ancora disponibile',
  preparing: 'Immagini in preparazione',
  unreleased: 'In attesa del rilascio',
  upcoming: 'Consultazione non ancora aperta',
  closed: 'Votazioni concluse',
};
export const jurySectionPath = (edition: string, section: string) =>
  `/api/jury/editions/${encodeURIComponent(edition)}/sections/${encodeURIComponent(section)}`;
export function boundZoom(value: number) {
  return Math.min(6, Math.max(1, value));
}
