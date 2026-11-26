import {
  competitionRequest,
  errorResponse,
} from '../../../../../../../../../server/competitions/http';
import { reviewPreview } from '../../../../../../../../../server/admissions';
type Context = {
  params: Promise<{
    organizationId: string;
    editionId: string;
    revisionId: string;
  }>;
};
async function serve(request: Request, { params }: Context, head: boolean) {
  try {
    const actor = await competitionRequest(request),
      { organizationId, editionId, revisionId } = await params;
    const bytes = await reviewPreview(
      actor,
      organizationId,
      editionId,
      revisionId,
    );
    return new Response(head ? null : new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
      },
    });
  } catch (error) {
    const response = errorResponse(error);
    return head
      ? new Response(null, {
          status: response.status,
          headers: response.headers,
        })
      : response;
  }
}
export const GET = (request: Request, context: Context) =>
  serve(request, context, false);
export const HEAD = (request: Request, context: Context) =>
  serve(request, context, true);
