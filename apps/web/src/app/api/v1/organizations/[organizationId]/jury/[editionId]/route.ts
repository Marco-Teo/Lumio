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
import { revokeJuryAssignment } from '../../../../../../../server/jury/preparation';
import { prepareJuryImages } from '../../../../../../../server/jury/images';
type Context = {
  params: Promise<{ organizationId: string; editionId: string }>;
};
export async function GET(request: Request, { params }: Context) {
  try {
    const actor = await competitionRequest(request);
    const { organizationId, editionId } = await params;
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
        ]),
        data: z.unknown(),
      })
      .strict()
      .parse(await request.json());
    const operations = {
      calendar: saveJuryCalendar,
      invite: createJuryInvitation,
      revokeInvitation: revokeJuryInvitation,
      revokeAssignment: revokeJuryAssignment,
      prepareImages: prepareJuryImages,
    };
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
