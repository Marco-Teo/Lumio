import { draftInvitationResponse } from '../../../../../../../../server/jury/draft-invitations-http';
type Context = {
  params: Promise<{ organizationId: string; editionId: string }>;
};
async function handle(request: Request, { params }: Context) {
  return draftInvitationResponse(request, {
    kind: 'edition',
    params: await params,
  });
}
export { handle as GET, handle as HEAD, handle as POST };
