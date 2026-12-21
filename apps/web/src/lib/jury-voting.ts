import { z } from 'zod';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const version = z.number().int().min(0).max(2147483647);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const juryVoteTargetSchema = z
  .object({
    editionId: uuid,
    sectionCode: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => !value.includes('\0')),
    workCode: z.uuidv4().transform((value) => value.toLowerCase()),
  })
  .strict()
  .readonly();
export const juryVoteDecisionSchema = z
  .discriminatedUnion('state', [
    z
      .object({
        state: z.literal('scored'),
        score: z.number().int().min(1).max(5),
      })
      .strict(),
    z.object({ state: z.literal('abstained') }).strict(),
    z.object({ state: z.literal('unrated') }).strict(),
  ])
  .readonly();
export const juryVoteInputSchema = z
  .object({
    rulesId: uuid,
    grantToken: hash,
    expectedVersion: version,
    commandId: uuid,
    decision: juryVoteDecisionSchema,
  })
  .strict()
  .readonly();
const fields = {
  code: z.uuidv4(),
  rulesId: z.uuid(),
  contract: z.literal('score-1-5-v1'),
  state: z.enum(['unrated', 'scored', 'abstained']),
  score: z.number().int().min(1).max(5).nullable(),
  version,
  updatedAt: z.iso.datetime({ offset: true }).nullable(),
};
function validState(value: z.infer<z.ZodObject<typeof fields>>) {
  return (
    (value.state === 'scored' ? value.score !== null : value.score === null) &&
    (value.version === 0
      ? value.state === 'unrated' && value.updatedAt === null
      : value.updatedAt !== null)
  );
}
export const juryVoteCurrentSchema = z
  .object({ ...fields, grantToken: hash })
  .strict()
  .refine(validState, 'Inconsistent evaluation state')
  .readonly();
export const juryVoteReceiptSchema = z
  .object({ ...fields, commandId: z.uuid(), changed: z.boolean() })
  .strict()
  .refine(
    (value) => validState(value) && (!value.changed || value.version > 0),
    'Inconsistent receipt',
  )
  .readonly();
export const juryVoteCurrentResponseSchema = z
  .object({ kind: z.literal('current'), evaluation: juryVoteCurrentSchema })
  .strict()
  .readonly();
export const juryVoteReceiptResponseSchema = z
  .object({ kind: z.literal('receipt'), receipt: juryVoteReceiptSchema })
  .strict()
  .readonly();
export const juryVoteErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'SESSION_INVALID',
  'MFA_REQUIRED',
  'ACCESS_UNAVAILABLE',
  'VOTING_UNAVAILABLE',
  'VOTING_NOT_OPEN',
  'VOTING_CLOSED',
  'VERSION_CONFLICT',
  'CONTEXT_STALE',
  'COMMAND_CONFLICT',
  'BUSY',
  'TEMPORARY_ERROR',
  'SAVE_UNCONFIRMED',
]);
export const juryVoteErrorSchema = z
  .object({
    code: juryVoteErrorCodeSchema,
    message: z.string(),
    requestId: z.uuid(),
    outcome: z.enum(['not-applied', 'unknown']),
  })
  .strict()
  .readonly();
export type JuryVoteTarget = z.infer<typeof juryVoteTargetSchema>;
export type JuryVoteInput = z.infer<typeof juryVoteInputSchema>;
export type JuryVoteErrorCode = z.infer<typeof juryVoteErrorCodeSchema>;
