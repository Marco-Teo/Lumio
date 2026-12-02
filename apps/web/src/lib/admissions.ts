import { z } from 'zod';
export const reviewCandidatesSchema = z.array(
  z
    .object({
      entryId: z.string(),
      entryVersion: z.number().int().positive(),
      sectionCode: z.string(),
      anonymousCode: z.uuid(),
      title: z.string(),
      photos: z.array(
        z.object({
          position: z.number().int().positive(),
          revisionId: z.string(),
        }),
      ),
    })
    .strict(),
);

export const admissionDecisionSchema = z
  .object({
    entryId: z.string().min(1),
    token: z.string().regex(/^[a-f0-9]{64}$/),
    decisionVersion: z.number().int().min(0),
    state: z.enum(['admitted', 'rejected']),
    reason: z.string().trim().max(2000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.state === 'rejected' && !value.reason)
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Indica il motivo del rifiuto.',
      });
  });
export const admissionLabels = {
  pending: 'Da esaminare',
  admitted: 'Ammessa',
  rejected: 'Rifiutata',
} as const;
export function admissionStateLabel(value: {
  state: keyof typeof admissionLabels;
  needsReview: boolean;
  historicalFrozen?: boolean;
}) {
  if (value.historicalFrozen)
    return 'Nel manifest storico: ammissione retroattiva non richiesta';
  return value.needsReview ? 'Da riesaminare' : admissionLabels[value.state];
}
export const workReviewSchema = z.object({
  id: z.string(),
  registrationId: z.string(),
  sectionCode: z.string(),
  title: z.string(),
  version: z.number(),
  token: z.string(),
  decisionVersion: z.number(),
  state: z.enum(['pending', 'admitted', 'rejected']),
  reason: z.string().nullable(),
  needsReview: z.boolean(),
  technicalReady: z.boolean(),
  submissionState: z.enum(['legacy', 'pending', 'submitted', 'unsupported']),
  frozen: z.boolean(),
  photos: z.array(
    z.object({
      position: z.number(),
      title: z.string().nullable(),
      revisionId: z.string().nullable(),
      status: z.string().nullable(),
      errorCode: z.string().nullable(),
    }),
  ),
});
export const workReviewsSchema = z.object({
  registrationState: z.enum(['unconfigured', 'upcoming', 'open', 'closed']),
  total: z.number(),
  registrations: z.number(),
  items: z.array(workReviewSchema),
  counts: z.object({
    total: z.number(),
    pending: z.number(),
    historicalFrozen: z.number(),
    admitted: z.number(),
    rejected: z.number(),
    technical: z.number(),
  }),
});
export type WorkReviews = z.infer<typeof workReviewsSchema>;
export const admissionNoticeSchema = z.object({
  id: z.string(),
  registrationId: z.string(),
  entryId: z.string(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
  state: z.enum(['admitted', 'rejected']),
  reason: z.string().nullable(),
  title: z.string(),
  contestName: z.string(),
  editionName: z.string(),
  superseded: z.boolean(),
});
export const admissionOwnerStateSchema = z.object({
  entryId: z.string(),
  title: z.string(),
  state: z.enum(['pending', 'admitted', 'rejected']),
  reason: z.string().nullable(),
  needsReview: z.boolean(),
  historicalFrozen: z.boolean(),
});
export const admissionFeedSchema = z.object({
  items: z.array(
    admissionNoticeSchema.extend({
      currentState: z.enum(['pending', 'admitted', 'rejected']),
      needsReview: z.boolean(),
      available: z.boolean(),
      thumbnailAvailable: z.boolean(),
    }),
  ),
  states: z.array(admissionOwnerStateSchema),
  enabled: z.boolean(),
  total: z.number().int().min(0),
  unread: z.number().int().min(0),
  page: z.number().int().min(0),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
});
