import { draftInvitationResponse } from '../../../../server/jury/draft-invitations-http';
function handle(request: Request) {
  return draftInvitationResponse(request, { kind: 'own' });
}
export { handle as GET, handle as HEAD, handle as POST };
