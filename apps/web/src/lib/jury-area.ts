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
export const juryStatusDescriptions: Record<JuryAssignment['status'], string> =
  {
    available:
      'Puoi aprire le fotografie di questa sezione durante il periodo indicato.',
    unavailable:
      'La consultazione non è ancora pronta. L’organizzatore deve completare la selezione delle opere, la preparazione delle copie e il rilascio. Per aggiornamenti, contatta l’organizzatore.',
    preparing:
      'Le copie private non sono ancora tutte pronte. Attendi il completamento della preparazione da parte dell’organizzatore.',
    unreleased:
      'Le copie sono in attesa del rilascio esplicito da parte dell’organizzatore.',
    upcoming:
      'Il periodo di giudizio non è ancora iniziato. Per consultare le foto serviranno anche copie pronte e rilascio dell’organizzatore.',
    closed:
      'Il periodo di giudizio è terminato. Questo non conclude automaticamente l’edizione e non pubblica i risultati.',
  };
export function juryInvitationLabel(status: string) {
  const labels: Record<string, string> = {
    pending: 'In attesa di accettazione',
    accepted: 'Accettato',
    expired: 'Scaduto',
    revoked: 'Revocato',
  };
  return labels[status] ?? 'Non disponibile';
}
export function juryAccessMessage(status?: number) {
  if (status === 401)
    return 'La sessione è scaduta o non è valida. Accedi di nuovo per continuare.';
  if (status === 403)
    return 'Per entrare nell’Area giuria servono email verificata e un accesso con codice autenticatore o di recupero per questa sessione.';
  if (status === 404)
    return 'La consultazione non è disponibile o l’incarico non è più attivo. Aggiorna l’elenco; se necessario, contatta l’organizzatore.';
  return 'Verifica dell’accesso non riuscita. Controlla la connessione e riprova.';
}
export const jurySectionPath = (edition: string, section: string) =>
  `/api/jury/editions/${encodeURIComponent(edition)}/sections/${encodeURIComponent(section)}`;
export function boundZoom(value: number) {
  return Math.min(6, Math.max(1, value));
}
