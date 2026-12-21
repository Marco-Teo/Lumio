import { z } from 'zod';
import { AccessError } from '../authorization';
import { assertCompetitionOrigin } from '../competitions/http';
import { jurySession } from './access';
import { juryHeaders } from './http';
import { JuryVoteError, readJuryVote, writeJuryVote } from './voting';
import {
  juryVoteErrorSchema,
  juryVoteCurrentResponseSchema,
  juryVoteReceiptResponseSchema,
} from '../../lib/jury-voting';

const active = new Map<string, number>();
let total = 0;
function reserve(actor: string) {
  const count = active.get(actor) ?? 0;
  if (count >= 2 || total >= 8)
    throw new JuryVoteError(
      429,
      'BUSY',
      'Sono già in corso altre operazioni. Attendi prima di riprovare.',
    );
  active.set(actor, count + 1);
  total++;
  return () => {
    const n = (active.get(actor) ?? 1) - 1;
    if (n) active.set(actor, n);
    else active.delete(actor);
    total--;
  };
}
async function body(request: Request) {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json' ||
    !request.body
  )
    throw new JuryVoteError(
      400,
      'INVALID_REQUEST',
      'Invia una valutazione JSON.',
    );
  const reader = request.body.getReader();
  let expired = false;
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  const timer = setTimeout(() => {
    expired = true;
    cancel();
  }, 5000);
  request.signal.addEventListener('abort', cancel, { once: true });
  try {
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      if (request.signal.aborted)
        throw new JuryVoteError(
          499,
          'TEMPORARY_ERROR',
          'Richiesta interrotta.',
        );
      const { done, value } = await reader.read();
      if (expired)
        throw new JuryVoteError(
          408,
          'TEMPORARY_ERROR',
          'Tempo di ricezione della richiesta scaduto.',
        );
      if (request.signal.aborted)
        throw new JuryVoteError(
          499,
          'TEMPORARY_ERROR',
          'Richiesta interrotta.',
        );
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        cancel();
        throw new JuryVoteError(
          400,
          'INVALID_REQUEST',
          'La richiesta supera il limite consentito.',
        );
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    ) as unknown;
  } catch (error) {
    if (error instanceof JuryVoteError) throw error;
    throw new JuryVoteError(
      400,
      'INVALID_REQUEST',
      'Controlla i dati JSON della valutazione.',
    );
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
function errorResponse(error: unknown, head: boolean) {
  let e = new JuryVoteError(
    503,
    'TEMPORARY_ERROR',
    'Servizio temporaneamente non disponibile.',
  );
  if (error instanceof JuryVoteError) e = error;
  else if (error instanceof z.ZodError || error instanceof SyntaxError)
    e = new JuryVoteError(
      400,
      'INVALID_REQUEST',
      'Controlla i dati della richiesta.',
    );
  else if (error instanceof AccessError)
    e = new JuryVoteError(
      error.status,
      error.status === 401
        ? 'SESSION_INVALID'
        : error.status === 403
          ? 'MFA_REQUIRED'
          : 'ACCESS_UNAVAILABLE',
      error.status === 401
        ? 'Accedi nuovamente per continuare.'
        : 'Accesso non consentito.',
    );
  const headers = {
    ...juryHeaders,
    ...(e.status === 429 || e.status === 503 ? { 'Retry-After': '1' } : {}),
  };
  const result = juryVoteErrorSchema.parse({
    code: e.code,
    message: e.message,
    requestId: crypto.randomUUID(),
    outcome: e.outcome,
  });
  return head
    ? new Response(null, { status: e.status, headers })
    : Response.json(result, { status: e.status, headers });
}
export async function juryVoteResponse(
  request: Request,
  params: unknown,
  head = false,
) {
  let release = () => {};
  try {
    // Shared exact Origin check, also used by existing competition mutations.
    try {
      assertCompetitionOrigin(request);
    } catch {
      throw new JuryVoteError(
        403,
        'ACCESS_UNAVAILABLE',
        'Origine della richiesta non consentita.',
      );
    }
    const actor = await jurySession(request.headers);
    if ([...new URL(request.url).searchParams].length)
      throw new JuryVoteError(
        400,
        'INVALID_REQUEST',
        'Non sono previsti parametri di ricerca.',
      );
    release = reserve(actor.id);
    if (request.method === 'POST') {
      const receipt = await writeJuryVote(
        actor,
        params,
        await body(request),
        request.signal,
      );
      return Response.json(
        juryVoteReceiptResponseSchema.parse({ kind: 'receipt', receipt }),
        { headers: juryHeaders },
      );
    }
    const evaluation = await readJuryVote(actor, params, request.signal);
    const result = juryVoteCurrentResponseSchema.parse({
      kind: 'current',
      evaluation,
    });
    return head
      ? new Response(null, { headers: juryHeaders })
      : Response.json(result, { headers: juryHeaders });
  } catch (error) {
    return errorResponse(error, head);
  } finally {
    release();
  }
}
