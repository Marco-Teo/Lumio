import { juryImageResponse } from '../../../../../../../../../server/jury/http';
type Context = {
  params: Promise<{ editionId: string; sectionCode: string; assetId: string }>;
};
export async function GET(request: Request, { params }: Context) {
  return juryImageResponse(request, await params);
}
export async function HEAD(request: Request, { params }: Context) {
  return juryImageResponse(request, await params, true);
}
