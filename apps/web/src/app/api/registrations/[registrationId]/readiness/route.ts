import { registrationReadiness } from '../../../../../server/participants/readiness';
import {
  competitionRequest,
  errorResponse,
  json,
} from '../../../../../server/competitions/http';

type Context = { params: Promise<{ registrationId: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    return json(
      await registrationReadiness(
        await competitionRequest(request),
        (await params).registrationId,
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
