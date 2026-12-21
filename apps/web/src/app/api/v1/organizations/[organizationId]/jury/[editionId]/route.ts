import { z } from 'zod';
import {
  competitionRequest,
  errorResponse,
  json,
} from '../../../../../../../server/competitions/http';
import {
  juryOverview,
  saveJuryCalendar,
  createJuryInvitation,
  revokeJuryInvitation,
} from '../../../../../../../server/jury/administration';
import {
  revokeJuryAssignment,
  freezeJurySelection,
} from '../../../../../../../server/jury/preparation';
import { prepareJuryImages } from '../../../../../../../server/jury/images';
import { releaseJuryImages } from '../../../../../../../server/jury/access';
import { authentication } from '../../../../../../../server/auth';
import { AccessError } from '../../../../../../../server/authorization';
import { reviewCandidates } from '../../../../../../../server/admissions';
import {
  votingOverview,
  changeVoting,
} from '../../../../../../../server/jury/voting-administration';
type Context = {
  params: Promise<{ organizationId: string; editionId: string }>;
};
export async function GET(request: Request, { params }: Context) {
  try {
    const actor = await competitionRequest(request);
    const { organizationId, editionId } = await params;
    const url = new URL(request.url);
    if (url.searchParams.get('operation') === 'voting') {
      const active = await authentication().api.getSession({
        headers: request.headers,
      });
      if (!active || active.user.id !== actor.id) throw new AccessError(401);
      return json(
        await votingOverview(
          { ...actor, sessionId: active.session.id },
          organizationId,
          editionId,
        ),
      );
    }
    if (url.searchParams.get('operation') === 'candidates')
      return json(
        await reviewCandidates(
          actor,
          organizationId,
          editionId,
          z.coerce
            .number()
            .int()
            .positive()
            .parse(url.searchParams.get('editionVersion')),
        ),
      );
    return json(await juryOverview(actor, organizationId, editionId));
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    const actor = await competitionRequest(request);
    const { organizationId, editionId } = await params;
    const body = z
      .object({
        operation: z.enum([
          'calendar',
          'invite',
          'revokeInvitation',
          'revokeAssignment',
          'prepareImages',
          'releaseImages',
          'freezeSelection',
          'confirmVoting',
          'activateVoting',
        ]),
        data: z.unknown(),
      })
      .strict()
      .parse(await request.json());
    if (
      body.operation === 'confirmVoting' ||
      body.operation === 'activateVoting'
    ) {
      const active = await authentication().api.getSession({
        headers: request.headers,
      });
      if (!active || active.user.id !== actor.id) throw new AccessError(401);
      return json(
        await changeVoting(
          { ...actor, sessionId: active.session.id },
          organizationId,
          editionId,
          body.operation,
          body.data,
        ),
      );
    }
    const operations = {
      calendar: saveJuryCalendar,
      invite: createJuryInvitation,
      revokeInvitation: revokeJuryInvitation,
      revokeAssignment: revokeJuryAssignment,
      prepareImages: prepareJuryImages,
      freezeSelection: freezeJurySelection,
    };
    if (body.operation === 'releaseImages') {
      const active = await authentication().api.getSession({
        headers: request.headers,
      });
      if (!active || active.user.id !== actor.id) throw new AccessError(401);
      return json(
        await releaseJuryImages(
          { ...actor, sessionId: active.session.id },
          organizationId,
          editionId,
          body.data,
          request.signal,
        ),
      );
    }
    return json(
      await operations[body.operation](
        actor,
        organizationId,
        editionId,
        body.data,
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export async function HEAD(request: Request, context: Context) {
  const response = await GET(request, context);
  return new Response(null, {
    status: response.status,
    headers: response.headers,
  });
}
