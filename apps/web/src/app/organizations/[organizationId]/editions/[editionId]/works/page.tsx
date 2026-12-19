import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { authentication } from '../../../../../../server/auth';
import { manage } from '../../../../../../server/competitions';
import { editionSchema } from '../../../../../../lib/competitions';
import { WorkReview } from '../../../../work-review';
import { AccessError } from '../../../../../../server/authorization';
export default async function Page({
  params,
}: {
  params: Promise<{ organizationId: string; editionId: string }>;
}) {
  const session = await authentication().api.getSession({
    headers: await headers(),
  });
  if (!session) redirect('/login');
  const { organizationId, editionId } = await params;
  try {
    const data = await manage(session.user, organizationId, async (tx) => {
      const edition = await tx.edition.findFirst({
        where: { id: editionId, organizationId },
        include: {
          contest: true,
          revisions: { orderBy: { version: 'desc' }, take: 1 },
        },
      });
      if (!edition) throw new AccessError(404);
      return edition;
    });
    const config = editionSchema.parse(data.revisions[0]?.configuration);
    return (
      <main className="platform organizer work-desk">
        <WorkReview
          key={`${organizationId}:${editionId}`}
          organizationId={organizationId}
          editionId={editionId}
          editionVersion={data.version}
          name={config.name}
          contestName={data.contest.name}
          status={data.status}
          closesAt={config.closesAt}
          sections={config.sections}
        />
      </main>
    );
  } catch (error) {
    if (error instanceof AccessError) {
      if (error.status === 404) notFound();
      return (
        <main className="platform organizer work-desk">
          <h1>Accesso non disponibile</h1>
          <p>
            Servono email verificata, MFA e autorizzazione amministrativa per
            questa organizzazione.
          </p>
        </main>
      );
    }
    throw error;
  }
}
