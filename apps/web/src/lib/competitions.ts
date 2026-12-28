import { z } from 'zod';
import { getRegulatoryProfile } from './regulatory-profiles';
import { freeSubmissionPolicyId } from './registration-submission';
import { fiafPublicationIssues } from './fiaf-publication';
import {
  regulatoryPhotoPolicySchema,
  supportedPhotoPolicy,
} from './fiaf-photo-policy';
import {
  regulatorySectionsSchema,
  fiaf2027SectionClassificationSchema,
} from './fiaf-classification';
import {
  maxPhotoBytes,
  maxPhotoPixels,
  photoSizeLabel,
} from '@lumio/media/limits';

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const contestSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: slugSchema,
    description: z.string().trim().max(5000),
  })
  .strict();

const optionalDate = z.iso.datetime().nullable();
const pixels = z.number().int().min(1).max(100000).nullable();
export const sectionSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    code: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .regex(/^[A-Z0-9-]+$/),
    description: z.string().trim().max(5000),
    theme: z.string().trim().max(500),
    type: z.enum(['single', 'portfolio']),
    minImages: z.number().int().min(1).max(100),
    maxImages: z.number().int().min(1).max(100),
    feeCents: z.number().int().min(0).max(10000000),
    specificRules: z.string().trim().max(5000),
  })
  .strict()
  .superRefine((section, ctx) => {
    if (section.minImages > section.maxImages)
      ctx.addIssue({
        code: 'custom',
        path: ['maxImages'],
        message: 'Il massimo immagini deve essere almeno uguale al minimo.',
      });
    if (
      section.type === 'single' &&
      (section.minImages !== 1 || section.maxImages !== 1)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['type'],
        message: 'Una fotografia singola contiene una sola immagine.',
      });
  });

export const editionSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: slugSchema,
    identifier: z.string().trim().min(1).max(40),
    // Exact immutable catalog ID pins normative revision and Lumio implementation.
    // No default: historical independent configurations keep their original shape.
    regulatoryProfile: z
      .object({ id: z.string().min(1).max(200) })
      .strict()
      .optional(),
    regulatorySections: regulatorySectionsSchema.optional(),
    regulatoryPhotoPolicy: regulatoryPhotoPolicySchema.optional(),
    // Only the organizer editor initializes this for new independent free drafts.
    submissionPolicy: z
      .object({ id: z.string().min(1).max(100) })
      .strict()
      .optional(),
    description: z.string().trim().max(5000),
    opensAt: optionalDate,
    closesAt: optionalDate,
    juryAt: optionalDate,
    awardsAt: optionalDate,
    regulations: z.string().trim().max(30000),
    privacy: z.string().trim().max(30000),
    imageRules: z
      .object({
        formats: z
          .array(z.enum(['jpeg', 'png', 'tiff']))
          .min(1)
          .max(3),
        maxBytes: z.number().int().positive().max(1000000000),
        minWidth: pixels,
        minHeight: pixels,
        maxLongEdge: pixels,
        maxShortEdge: pixels,
        colorProfile: z.enum(['any', 'srgb']),
      })
      .strict(),
    paymentMode: z.enum(['free', 'manual']),
    currency: z.enum(['EUR', 'USD', 'GBP']),
    votingMethod: z.enum([
      '1-5',
      '1-10',
      'yes-no',
      'admission',
      'shortlist',
      'ranking',
    ]),
    sections: z.array(sectionSchema).max(100),
  })
  .strict()
  .superRefine((edition, ctx) => {
    const fail = (message: string, path: Array<string | number>) =>
      ctx.addIssue({ code: 'custom', message, path });
    edition.sections.forEach((section, index) => {
      if (
        edition.sections.some(
          (other, otherIndex) =>
            otherIndex < index && other.code === section.code,
        )
      )
        fail(
          'Questo codice è già usato da un’altra sezione. Scegli un codice diverso.',
          ['sections', index, 'code'],
        );
      if (edition.paymentMode === 'free' && section.feeCents > 0)
        fail(
          'Imposta la quota a 0 per un’edizione gratuita, oppure scegli il pagamento manuale.',
          ['sections', index, 'feeCents'],
        );
    });
    const dateFields = ['opensAt', 'closesAt', 'juryAt', 'awardsAt'] as const;
    const dateLabels = {
      opensAt: 'Apertura iscrizioni',
      closesAt: 'Chiusura iscrizioni',
      juryAt: 'Data giuria',
      awardsAt: 'Data premiazione',
    };
    let previous: (typeof dateFields)[number] | undefined;
    for (const key of dateFields) {
      const value = edition[key];
      if (!value) continue;
      if (previous && value <= edition[previous]!)
        fail(
          `Scegli una data e un’ora successive a «${dateLabels[previous]}».`,
          [key],
        );
      previous = key;
    }
    const rules = edition.imageRules;
    if (
      rules.maxShortEdge &&
      rules.maxLongEdge &&
      rules.maxShortEdge > rules.maxLongEdge
    )
      fail('Il lato corto massimo non può superare il lato lungo massimo.', [
        'imageRules',
        'maxShortEdge',
      ]);
    if (
      rules.maxLongEdge &&
      [rules.minWidth, rules.minHeight].some(
        (min) => min !== null && min > rules.maxLongEdge!,
      )
    )
      fail(
        'Il lato lungo massimo deve essere almeno uguale alle dimensioni minime impostate.',
        ['imageRules', 'maxLongEdge'],
      );
    if (
      rules.maxShortEdge &&
      rules.minWidth &&
      rules.minHeight &&
      Math.min(rules.minWidth, rules.minHeight) > rules.maxShortEdge
    )
      fail(
        'Il lato corto massimo è inferiore alle dimensioni minime impostate.',
        ['imageRules', 'maxShortEdge'],
      );
  });

// Preserve historical reads; current constraints apply only to draft writes/publication.
export const editionWriteSchema = editionSchema.superRefine((edition, ctx) => {
  if (
    edition.submissionPolicy &&
    (edition.submissionPolicy.id !== freeSubmissionPolicyId ||
      edition.paymentMode !== 'free' ||
      edition.regulatoryProfile !== undefined)
  )
    ctx.addIssue({
      code: 'custom',
      path: ['submissionPolicy'],
      message:
        'L’invio definitivo è disponibile solo per le edizioni gratuite indipendenti con una modalità supportata.',
    });
  if (edition.regulatoryPhotoPolicy && !supportedPhotoPolicy(edition))
    ctx.addIssue({
      code: 'custom',
      path: ['regulatoryPhotoPolicy'],
      message:
        'La policy fotografica deve essere disponibile e riferita al profilo FIAF selezionato.',
    });
  const mapping = edition.regulatorySections;
  if (mapping) {
    const profile = getRegulatoryProfile(mapping.profileId);
    if (
      !edition.regulatoryProfile ||
      mapping.profileId !== edition.regulatoryProfile.id ||
      profile?.authority !== 'FIAF' ||
      profile.normativeVersion !== '2027'
    )
      ctx.addIssue({
        code: 'custom',
        path: ['regulatorySections'],
        message:
          'La classificazione deve riferirsi al profilo FIAF 2027 selezionato. Conferma come gestire la mappatura prima di salvare.',
      });
    mapping.sections.forEach((classification, index) => {
      const path = ['regulatorySections', 'sections', index];
      if (
        !edition.sections.some(
          (section) => section.code === classification.sectionCode,
        )
      )
        ctx.addIssue({
          code: 'custom',
          path,
          message:
            'La classificazione fa riferimento a una sezione inesistente. Aggiorna il codice locale o rimuovi esplicitamente la mappatura.',
        });
      if (
        mapping.sections.some(
          (other, otherIndex) =>
            otherIndex < index &&
            other.sectionCode === classification.sectionCode,
        )
      )
        ctx.addIssue({
          code: 'custom',
          path,
          message:
            'Ogni codice locale può avere una sola classificazione normativa.',
        });
      const parsed =
        fiaf2027SectionClassificationSchema.safeParse(classification);
      if (!parsed.success)
        for (const issue of parsed.error.issues)
          ctx.addIssue({
            code: 'custom',
            path: [...path, ...issue.path],
            message:
              issue.code === 'custom'
                ? issue.message
                : 'Scegli una classificazione FIAF 2027 disponibile.',
          });
    });
  }
  if (
    edition.regulatoryProfile &&
    !getRegulatoryProfile(edition.regulatoryProfile.id)
  )
    ctx.addIssue({
      code: 'custom',
      path: ['regulatoryProfile'],
      message:
        'Il profilo normativo selezionato non è disponibile. Scegli uno dei profili del catalogo.',
    });
  const rules = edition.imageRules;
  if (rules.maxBytes > maxPhotoBytes)
    ctx.addIssue({
      code: 'custom',
      path: ['imageRules', 'maxBytes'],
      message: 'Imposta al massimo ' + photoSizeLabel(maxPhotoBytes) + '.',
    });
  if ((rules.minWidth ?? 1) * (rules.minHeight ?? 1) > maxPhotoPixels)
    ctx.addIssue({
      code: 'custom',
      path: ['imageRules', 'minHeight'],
      message:
        'Le dimensioni minime richiedono più di 40 megapixel. Riduci la larghezza o l’altezza minima.',
    });
});

export type EditionConfiguration = z.infer<typeof editionSchema>;
export type SectionConfiguration = z.infer<typeof sectionSchema>;
export function publicationIssues(config: EditionConfiguration): string[] {
  const general = [
    !config.description && 'Inserisci la descrizione dell’edizione.',
    !config.opensAt && 'Imposta l’apertura delle iscrizioni.',
    !config.closesAt && 'Imposta la chiusura delle iscrizioni.',
    !config.juryAt && 'Imposta la data della giuria.',
    !config.awardsAt && 'Imposta la data della premiazione.',
    !config.regulations && 'Inserisci il regolamento.',
    !config.privacy && 'Inserisci l’informativa privacy.',
    config.sections.length === 0 && 'Aggiungi almeno una sezione.',
  ].filter((issue): issue is string => typeof issue === 'string');
  return [...general, ...fiafPublicationIssues(config)];
}
export function emptyEdition(
  name: string,
  slug: string,
  identifier: string,
): EditionConfiguration {
  return {
    name,
    slug,
    identifier,
    description: '',
    opensAt: null,
    closesAt: null,
    juryAt: null,
    awardsAt: null,
    regulations: '',
    privacy: '',
    imageRules: {
      formats: ['jpeg'],
      maxBytes: 5000000,
      minWidth: null,
      minHeight: null,
      maxLongEdge: null,
      maxShortEdge: null,
      colorProfile: 'any',
    },
    paymentMode: 'free',
    currency: 'EUR',
    votingMethod: '1-5',
    sections: [],
  };
}
