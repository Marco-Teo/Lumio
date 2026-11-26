import {
  competitionRequest,
  errorResponse,
  json,
} from '../../../../server/competitions/http';
import {
  notificationSettings,
  notificationFeed,
} from '../../../../server/admissions';
import { z } from 'zod';
export async function GET(request: Request) {
  try {
    const actor = await competitionRequest(request);
    const registrationId = new URL(request.url).searchParams.get(
      'registrationId',
    );
    const page = z.coerce
      .number()
      .int()
      .min(0)
      .max(100000)
      .parse(new URL(request.url).searchParams.get('page') ?? 0);
    return json(await notificationFeed(actor, registrationId, page));
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request) {
  try {
    return json(
      await notificationSettings(
        await competitionRequest(request),
        await request.json(),
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
