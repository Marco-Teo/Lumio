import { z } from 'zod';

export const freeSubmissionPolicyId = 'free-submission-v1' as const;
export const submissionInputSchema = z
  .object({
    schemaVersion: z.literal(1),
    contentToken: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const submissionReceiptSchema = z
  .object({
    registrationId: z.string(),
    submittedAt: z.iso.datetime({ offset: true }),
    schemaVersion: z.literal(1),
    contentToken: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export function supportsSubmission(config: {
  paymentMode: string;
  submissionPolicy?: { id: string };
}) {
  return (
    config.paymentMode === 'free' &&
    config.submissionPolicy?.id === freeSubmissionPolicyId
  );
}
