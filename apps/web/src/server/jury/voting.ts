import { Prisma } from '@lumio/database';
import { z } from 'zod';
import { database } from '../database';
import type { JurySession } from './access';
import { juryAssignmentsSchema } from '../../lib/jury-area';
import {
  juryVoteCurrentSchema,
  juryVoteInputSchema,
  juryVoteReceiptSchema,
  juryVoteTargetSchema,
  type JuryVoteErrorCode,
  type JuryVoteTarget,
} from '../../lib/jury-voting';

export class JuryVoteError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: JuryVoteErrorCode,
    message: string,
    public readonly outcome: 'not-applied' | 'unknown' = 'not-applied',
  ) {
    super(message);
  }
}
const temporary = (write: boolean) =>
  new JuryVoteError(
    503,
    write ? 'SAVE_UNCONFIRMED' : 'TEMPORARY_ERROR',
    write
      ? 'Salvataggio non confermato. Recupera la valutazione e ritenta lo stesso comando, senza cambiarlo.'
      : 'Servizio temporaneamente non disponibile. Riprova.',
    write ? 'unknown' : 'not-applied',
  );
function checkSignal(signal?: AbortSignal) {
  if (signal?.aborted)
    throw new JuryVoteError(499, 'TEMPORARY_ERROR', 'Richiesta interrotta.');
}
async function transaction<T>(
  actor: JurySession,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  signal?: AbortSignal,
) {
  checkSignal(signal);
  return database().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true),set_config('statement_timeout','6000ms',true),set_config('lock_timeout','2000ms',true)`;
      checkSignal(signal);
      const result = await action(tx);
      checkSignal(signal); // Throw before COMMIT if cancellation was already observed.
      return result;
    },
    { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 8000 },
  );
}
const sqlCause = z.object({
  driverAdapterError: z.object({
    cause: z.object({ originalCode: z.string(), originalMessage: z.string() }),
  }),
});
function cause(error: unknown) {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2010'
  )
    return null;
  const parsed = sqlCause.safeParse(error.meta);
  return parsed.success ? parsed.data.driverAdapterError.cause : null;
}
function known(error: unknown) {
  const sql = cause(error);
  if (sql?.originalCode !== 'P0001') return null;
  const errors: Record<string, JuryVoteError> = {
    JURY_SESSION_INVALID: new JuryVoteError(
      401,
      'SESSION_INVALID',
      'La sessione non è valida. Accedi nuovamente.',
    ),
    JURY_MFA_REQUIRED: new JuryVoteError(
      403,
      'MFA_REQUIRED',
      'Completa un accesso con autenticazione a due fattori per questa sessione.',
    ),
    JURY_VOTING_UNAVAILABLE: new JuryVoteError(
      404,
      'VOTING_UNAVAILABLE',
      'La valutazione richiesta non è disponibile.',
    ),
    JURY_VOTE_INVALID: new JuryVoteError(
      400,
      'INVALID_REQUEST',
      'Controlla i dati della valutazione.',
    ),
    JURY_VOTE_STALE: new JuryVoteError(
      409,
      'VERSION_CONFLICT',
      'La valutazione è cambiata. Recupera lo stato corrente prima di modificarla.',
    ),
    JURY_VOTE_CONTEXT_STALE: new JuryVoteError(
      409,
      'CONTEXT_STALE',
      'Il contesto è cambiato. Recupera nuovamente la tua valutazione.',
    ),
    JURY_VOTE_COMMAND_CONFLICT: new JuryVoteError(
      409,
      'COMMAND_CONFLICT',
      'Questo comando è già stato utilizzato con dati diversi.',
    ),
  };
  return errors[sql.originalMessage] ?? null;
}
async function failure(
  error: unknown,
  actor: JurySession,
  target: JuryVoteTarget,
  write: boolean,
  signal?: AbortSignal,
): Promise<never> {
  if (error instanceof JuryVoteError) throw error;
  const mapped = known(error);
  if (mapped) throw mapped;
  const sql = cause(error);
  if (
    sql?.originalCode === 'P0001' &&
    sql.originalMessage === 'JURY_UNAVAILABLE'
  ) {
    // Classification only through the existing authorized SQL projection.
    // A revoked/foreign section is absent: never infer a calendar from an ID.
    try {
      const items = await transaction(
        actor,
        async (tx) => {
          const [row] = await tx.$queryRaw<
            { items: unknown }[]
          >`SELECT public.jury_assignments(${actor.sessionId}) AS items`;
          return juryAssignmentsSchema.parse(row.items);
        },
        signal,
      );
      const item = items.find(
        (value) =>
          value.editionId === target.editionId &&
          value.sectionCode === target.sectionCode,
      );
      if (item?.status === 'closed')
        throw new JuryVoteError(
          409,
          'VOTING_CLOSED',
          'Il periodo di valutazione è concluso.',
        );
      if (item?.status === 'upcoming')
        throw new JuryVoteError(
          409,
          'VOTING_NOT_OPEN',
          'Il periodo di valutazione non è ancora iniziato.',
        );
    } catch (classification) {
      if (classification instanceof JuryVoteError) throw classification;
      const access = known(classification);
      if (access) throw access;
      // Classification failure cannot reveal extra information or authorize a retry.
    }
    throw new JuryVoteError(
      404,
      'ACCESS_UNAVAILABLE',
      'La valutazione non è accessibile.',
    );
  }
  if (sql && ['55P03', '57014', '40P01', '40001'].includes(sql.originalCode))
    throw new JuryVoteError(
      503,
      'TEMPORARY_ERROR',
      'Operazione temporaneamente non disponibile. Riprova lo stesso comando.',
    );
  throw temporary(write);
}
export async function readJuryVote(
  actor: JurySession,
  targetInput: unknown,
  signal?: AbortSignal,
) {
  const target = juryVoteTargetSchema.parse(targetInput);
  try {
    return await transaction(
      actor,
      async (tx) => {
        const [row] = await tx.$queryRaw<
          { value: unknown }[]
        >`SELECT public.jury_vote_read(${actor.sessionId},${target.editionId},${target.sectionCode},${target.workCode}) AS value`;
        const value = juryVoteCurrentSchema.parse(row.value);
        if (value.code !== target.workCode)
          throw new Error('Invalid vote output');
        return value;
      },
      signal,
    );
  } catch (error) {
    return failure(error, actor, target, false, signal);
  }
}
export async function writeJuryVote(
  actor: JurySession,
  targetInput: unknown,
  input: unknown,
  signal?: AbortSignal,
) {
  const target = juryVoteTargetSchema.parse(targetInput),
    data = juryVoteInputSchema.parse(input);
  try {
    const receipt = await transaction(
      actor,
      async (tx) => {
        const [row] = await tx.$queryRaw<
          { value: unknown }[]
        >`SELECT public.jury_vote_write(${actor.sessionId},${target.editionId},${target.sectionCode},${target.workCode},${data.rulesId},${data.grantToken},${data.expectedVersion},${data.commandId}::uuid,${JSON.stringify(data.decision)}::jsonb) AS value`;
        const value = juryVoteReceiptSchema.parse(row.value);
        if (
          value.code !== target.workCode ||
          value.rulesId !== data.rulesId ||
          value.commandId !== data.commandId
        )
          throw new Error('Invalid vote receipt');
        return value;
      },
      signal,
    );
    // A connection/response loss can be ambiguous even after COMMIT succeeded.
    if (signal?.aborted) throw temporary(true);
    return receipt;
  } catch (error) {
    return failure(error, actor, target, true, signal);
  }
}
