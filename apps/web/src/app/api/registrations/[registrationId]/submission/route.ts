import {
  competitionRequest,
  errorResponse,
  json,
} from '../../../../../server/competitions/http';
import { authentication } from '../../../../../server/auth';
import { AccessError } from '../../../../../server/authorization';
import {
  submissionReceipt,
  submitRegistration,
} from '../../../../../server/participants/submission';

type Context = { params: Promise<{ registrationId: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    return json(
      await submissionReceipt(
        await competitionRequest(request),
        (await params).registrationId,
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    const actor = await competitionRequest(request);
    const session = await authentication().api.getSession({
      headers: request.headers,
    });
    if (!session || session.user.id !== actor.id) throw new AccessError(401);
    return json(
      await submitRegistration(
        { ...actor, sessionId: session.session.id },
        (await params).registrationId,
        await request.json(),
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
