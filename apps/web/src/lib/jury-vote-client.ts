import { z } from 'zod';
import { jurySectionPath } from './jury-area';
import {
  juryVoteCurrentResponseSchema,
  juryVoteReceiptResponseSchema,
  juryVoteErrorSchema,
  type JuryVoteInput,
  type JuryVoteErrorCode,
} from './jury-voting';

export type CurrentVote = z.infer<
  typeof juryVoteCurrentResponseSchema
>['evaluation'];
export type VoteReceipt = z.infer<
  typeof juryVoteReceiptResponseSchema
>['receipt'];
export type VoteDecision = JuryVoteInput['decision'];
export class VoteRequestError extends Error {
  constructor(
    readonly code: JuryVoteErrorCode,
    readonly status: number,
  ) {
    super('Valutazione non disponibile');
  }
}
export function votePath(edition: string, section: string, code: string) {
  return `${jurySectionPath(edition, section)}/works/${encodeURIComponent(code)}/vote`;
}
export function sameDecision(
  a: { state: VoteDecision['state']; score?: number | null },
  b: { state: VoteDecision['state']; score?: number | null },
) {
  return (
    a.state === b.state &&
    (a.state !== 'scored' || (b.state === 'scored' && a.score === b.score))
  );
}
export function receiptIsCurrent(receipt: VoteReceipt, current: CurrentVote) {
  return (
    receipt.code === current.code &&
    receipt.rulesId === current.rulesId &&
    receipt.version === current.version &&
    sameDecision(receipt, current)
  );
}
export async function fetchVote(
  path: string,
  signal: AbortSignal,
  command?: JuryVoteInput,
) {
  try {
    const response = await fetch(path, {
      method: command ? 'POST' : 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      ...(command
        ? {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(command),
          }
        : {}),
    });
    const data: unknown = await response.json();
    if (!response.ok) {
      const error = juryVoteErrorSchema.safeParse(data);
      if (error.success)
        throw new VoteRequestError(error.data.code, response.status);
      throw new Error('Invalid response');
    }
    return command
      ? juryVoteReceiptResponseSchema.parse(data)
      : juryVoteCurrentResponseSchema.parse(data);
  } catch (error) {
    if (error instanceof VoteRequestError) throw error;
    throw new VoteRequestError(
      command ? 'SAVE_UNCONFIRMED' : 'TEMPORARY_ERROR',
      503,
    );
  }
}
