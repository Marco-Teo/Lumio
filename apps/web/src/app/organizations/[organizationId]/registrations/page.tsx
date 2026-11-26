import Link from 'next/link';
import { z } from 'zod';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { authentication } from '../../../../server/auth';
import { AccessError } from '../../../../server/authorization';
import { organizationRegistrations } from '../../../../server/participants';
import {
  registrationStatusLabels,
  snapshotProfile,
} from '../../../../lib/participants';
export default async function OrganizationRegistrations({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { organizationId } = await params;
  const result = z.coerce
    .number()
    .int()
    .min(0)
    .max(100000)
    .safeParse((await searchParams).page ?? 0);
  if (!result.success) notFound();
  const page = result.data;
  const session = await authentication().api.getSession({
    headers: await headers(),
  });
  if (!session) redirect('/login');
  let registrations;
  try {
    registrations = await organizationRegistrations(
      session.user,
      organizationId,
      page,
    );
  } catch (error) {
    if (error instanceof AccessError && error.status === 404) notFound();
    if (error instanceof AccessError && error.status === 403)
      return (
        <main>
          <Link href="/account">Il tuo account</Link>
          <p>
            Per consultare le iscrizioni servono organizzazione attiva,
            membership amministrativa e autenticatore attivo.
          </p>
        </main>
      );
    throw error;
  }
  return (
    <main className="platform">
      <h1>Iscrizioni dell’organizzazione</h1>
      <p>
        Pagina {page + 1}, fino a 20 iscrizioni. L’ammissione riguarda le
        singole opere: apri l’edizione per esaminarle.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Partecipante</th>
              <th>Email</th>
              <th>Edizione</th>
              <th>Stato</th>
            </tr>
          </thead>
          <tbody>
            {registrations.map((registration) => {
              const snapshot = snapshotProfile(registration.profileSnapshot);
              return (
                <tr key={registration.id}>
                  <td>
                    {snapshot.profile.firstName} {snapshot.profile.lastName}
                  </td>
                  <td>{snapshot.email}</td>
                  <td>
                    <Link
                      href={`/organizations/${organizationId}/editions/${registration.editionId}/works`}
                    >
                      {registration.editionName} — Iscrizioni e opere
                    </Link>
                  </td>
                  <td>{registrationStatusLabels[registration.status]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <nav className="actions" aria-label="Pagine iscrizioni">
        {page > 0 && <Link href={`?page=${page - 1}`}>Precedenti</Link>}
        {registrations.length === 20 && (
          <Link href={`?page=${page + 1}`}>Successive</Link>
        )}
      </nav>
      {!registrations.length && (
        <p>Nessuna iscrizione in questa organizzazione.</p>
      )}
    </main>
  );
}
