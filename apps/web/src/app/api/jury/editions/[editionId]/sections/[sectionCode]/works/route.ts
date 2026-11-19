import { z } from 'zod';
import {
  jurySession,
  listJuryWorks,
} from '../../../../../../../../server/jury/access';
import {
  juryError,
  juryHeaders,
} from '../../../../../../../../server/jury/http';
type Context = { params: Promise<{ editionId: string; sectionCode: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const actor = await jurySession(request.headers);
    const { editionId, sectionCode } = await params;
    const query = new URL(request.url).searchParams;
    const { after } = z
      .object({ after: z.uuidv4().optional() })
      .strict()
      .parse(Object.fromEntries(query));
    if (query.getAll('after').length > 1)
      throw new z.ZodError([
        {
          code: 'custom',
          path: ['after'],
          message: 'Un solo cursore è ammesso.',
        },
      ]);
    return Response.json(
      await listJuryWorks(actor, editionId, sectionCode, after),
      { headers: juryHeaders },
    );
  } catch (error) {
    return juryError(error);
  }
}
