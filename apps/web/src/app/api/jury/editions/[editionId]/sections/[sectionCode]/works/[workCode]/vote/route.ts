import { juryVoteResponse } from '../../../../../../../../../../server/jury/voting-http';

type Context = {
  params: Promise<{ editionId: string; sectionCode: string; workCode: string }>;
};
export async function GET(request: Request, { params }: Context) {
  return juryVoteResponse(request, await params);
}
export async function HEAD(request: Request, { params }: Context) {
  return juryVoteResponse(request, await params, true);
}
export async function POST(request: Request, { params }: Context) {
  return juryVoteResponse(request, await params);
}
