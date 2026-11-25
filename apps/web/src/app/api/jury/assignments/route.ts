import { jurySession } from '../../../../server/jury/access';
import { juryAssignments } from '../../../../server/jury/discovery';
import { juryError, juryHeaders } from '../../../../server/jury/http';
export async function GET(request: Request) {
  try {
    return Response.json(
      await juryAssignments(await jurySession(request.headers)),
      { headers: juryHeaders },
    );
  } catch (error) {
    return juryError(error);
  }
}
