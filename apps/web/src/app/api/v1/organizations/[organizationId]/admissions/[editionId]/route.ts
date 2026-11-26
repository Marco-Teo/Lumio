import { z } from 'zod';
import {
  competitionRequest,
  errorResponse,
  json,
} from '../../../../../../../server/competitions/http';
import {
  decideWork,
  reviewedWorks,
  editionRegistrations,
} from '../../../../../../../server/admissions';
type Context = {
  params: Promise<{ organizationId: string; editionId: string }>;
};
export async function GET(request: Request, { params }: Context) {
  try {
    const actor = await competitionRequest(request),
      { organizationId, editionId } = await params,
      url = new URL(request.url);
    const page = z.coerce
      .number()
      .int()
      .min(0)
      .max(100000)
      .parse(url.searchParams.get('page') ?? 0);
    const filter = z
      .enum(['all', 'pending', 'admitted', 'rejected', 'technical'])
      .parse(url.searchParams.get('filter') ?? 'all');
    if (url.searchParams.get('operation') === 'registrations')
      return json(
        await editionRegistrations(actor, organizationId, editionId, page),
      );
    return json(
      await reviewedWorks(
        actor,
        organizationId,
        editionId,
        page,
        filter,
        url.searchParams.get('registrationId'),
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    const actor = await competitionRequest(request),
      { organizationId, editionId } = await params;
    return json(
      await decideWork(actor, organizationId, editionId, await request.json()),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
