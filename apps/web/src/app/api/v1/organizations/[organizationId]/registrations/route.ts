import { organizationRegistrations } from '../../../../../../server/participants';
import { z } from 'zod';
import {
  competitionRequest,
  errorResponse,
  json,
} from '../../../../../../server/competitions/http';
export async function GET(
  request: Request,
  { params }: { params: Promise<{ organizationId: string }> },
) {
  try {
    return json(
      await organizationRegistrations(
        await competitionRequest(request),
        (await params).organizationId,
        z.coerce
          .number()
          .int()
          .min(0)
          .max(100000)
          .parse(new URL(request.url).searchParams.get('page') ?? 0),
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
