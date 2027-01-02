import { z } from 'zod';
import {
  draftInvitationCommand,
  draftInvitationReply,
} from '../../lib/jury-draft-invitations';
import { AccessError } from '../authorization';
import { CompetitionError } from '../competitions';
import { assertCompetitionOrigin } from '../competitions/http';
import { authentication } from '../auth';
import { juryHeaders } from './http';
import {
  createDraftInvitation,
  editionDraftInvitations,
  ownDraftInvitations,
  replyToDraftInvitation,
  revokeDraftInvitation,
} from './draft-invitations';

const targetSchema = z.strictObject({
  organizationId: z.uuid(),
  editionId: z.uuid(),
});
type Scope = { kind: 'own' } | { kind: 'edition'; params: unknown };

async function readCommand(request: Request) {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json' ||
    !request.body
  )
    return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '',
    size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) {
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function draftInvitationResponse(request: Request, scope: Scope) {
  const write = request.method === 'POST';
  const respond = (body: unknown, status = 200) =>
    request.method === 'HEAD'
      ? new Response(null, { status, headers: juryHeaders })
      : Response.json(body, { status, headers: juryHeaders });
  const failure = (status: number, code: string, message: string) =>
    respond({ code, message, requestId: crypto.randomUUID() }, status);
  const invalid = () =>
    failure(400, 'INVALID_REQUEST', 'Controlla i dati della richiesta.');
  try {
    assertCompetitionOrigin(request);
  } catch {
    return failure(
      403,
      'ORIGIN_DENIED',
      'Origine della richiesta non consentita.',
    );
  }
  try {
    const active = await authentication().api.getSession({
      headers: request.headers,
    });
    if (!active) throw new AccessError(401);
    const { id, emailVerified, twoFactorEnabled } = active.user;
    if (!emailVerified || !twoFactorEnabled)
      return failure(
        403,
        'VERIFICATION_REQUIRED',
        'Verifica l’indirizzo email e completa l’accesso con MFA.',
      );
    const actor = {
      id,
      sessionId: active.session.id,
      emailVerified,
      twoFactorEnabled,
    };
    if (new URL(request.url).search) return invalid();
    if (scope.kind === 'own') {
      if (!write) return respond(await ownDraftInvitations(actor));
      const reply = draftInvitationReply.safeParse(await readCommand(request));
      if (!reply.success) return invalid();
      await replyToDraftInvitation(actor, reply.data);
      return respond({ invitationId: reply.data.invitationId });
    }
    const target = targetSchema.safeParse(scope.params);
    if (!target.success) return invalid();
    if (!write)
      return respond(await editionDraftInvitations(actor, target.data));
    const command = draftInvitationCommand.safeParse(
      await readCommand(request),
    );
    if (!command.success) return invalid();
    const { operation, data } = command.data;
    if (operation === 'invite') {
      const invitationId = await createDraftInvitation(
        actor,
        target.data,
        data,
      );
      return respond({ invitationId }, 201);
    }
    await revokeDraftInvitation(actor, target.data, data);
    return respond({ invitationId: data.invitationId });
  } catch (error) {
    if (error instanceof AccessError) {
      if (error.status === 401)
        return failure(401, 'SESSION_INVALID', 'Accedi di nuovo.');
      if (error.status === 403)
        return failure(403, 'ACCESS_DENIED', error.message);
      return failure(404, 'UNAVAILABLE', 'Risorsa non disponibile.');
    }
    if (error instanceof CompetitionError && error.status === 409) {
      return failure(
        409,
        'INVITATION_CONFLICT',
        scope.kind === 'own'
          ? 'Invito non più valido o risposta già registrata. Ricarica gli inviti per verificare lo stato.'
          : error.message,
      );
    }
    // A transport failure can occur after COMMIT. Never automatically repeat a command.
    return write
      ? failure(
          503,
          'OUTCOME_UNKNOWN',
          'Esito non confermato. Ricarica gli inviti prima di riprovare.',
        )
      : failure(
          503,
          'TEMPORARILY_UNAVAILABLE',
          'Inviti temporaneamente non disponibili.',
        );
  }
}
