import { notificationThumbnail } from '../../../../../../server/admissions';
import {
  competitionRequest,
  errorResponse,
} from '../../../../../../server/competitions/http';
type Context = { params: Promise<{ noticeId: string }> };
async function serve(request: Request, { params }: Context) {
  try {
    const bytes = await notificationThumbnail(
      await competitionRequest(request),
      (await params).noticeId,
    );
    return new Response(
      request.method === 'HEAD' ? null : new Uint8Array(bytes),
      {
        headers: {
          'Content-Type': 'image/webp',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export const GET = serve;
export const HEAD = serve;
