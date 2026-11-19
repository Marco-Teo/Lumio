import {
  competitionRequest,
  errorResponse,
  json,
} from '../../../../server/competitions/http';
import {
  ownJuryInvitations,
  acceptJuryInvitation,
} from '../../../../server/jury/administration';
export async function GET(request: Request) {
  try {
    return json(await ownJuryInvitations(await competitionRequest(request)));
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request) {
  try {
    return json(
      await acceptJuryInvitation(
        await competitionRequest(request),
        await request.json(),
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
