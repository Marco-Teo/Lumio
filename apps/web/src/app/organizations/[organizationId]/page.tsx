import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { authentication } from '../../../server/auth';
import { AccessError } from '../../../server/authorization';
import { listCompetitions } from '../../../server/competitions';
import { CompetitionConsole } from './competition-console';

export default async function OrganizationCompetitions({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const session = await authentication().api.getSession({
    headers: await headers(),
  });
  if (!session) redirect('/login');
  const { organizationId } = await params;
  let data;
  try {
    data = await listCompetitions(session.user, organizationId);
  } catch (error) {
    if (error instanceof AccessError && error.status === 404) notFound();
    if (error instanceof AccessError && error.status === 403)
      return (
        <main className="platform organizer">
          <Link href="/organizations">Le tue organizzazioni</Link>
          <h1>Accesso non disponibile</h1>
          <p>
            L’organizzazione deve essere attiva e il tuo account deve avere
            email verificata e autenticatore attivo.
          </p>
          <Link href="/account">Il tuo account</Link>
        </main>
      );
    throw error;
  }
  return (
    <main className="platform organizer">
      <div className="page-heading">
        <p className="eyebrow">AREA ORGANIZZATORE</p>
        <h1>{data.organization.name}</h1>
        <p className="page-description">
          Concorsi, edizioni e gestione della giuria.
        </p>
      </div>
      <nav
        className="actions organization-actions"
        aria-label="Gestione organizzazione"
      >
        <Link href="#organization-contests">
          Vai ai concorsi e alle edizioni
        </Link>
        <Link href="#contest-editor">Crea un concorso</Link>
      </nav>
      <CompetitionConsole organizationId={organizationId} />
    </main>
  );
}
