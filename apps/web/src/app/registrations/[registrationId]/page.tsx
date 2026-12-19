import Link from 'next/link';
import { AdmissionNotices } from '../../account/admission-notices';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { authentication } from '../../../server/auth';
import { registrationDetail } from '../../../server/participants';
import { AccessError } from '../../../server/authorization';
import { editionSchema } from '../../../lib/competitions';
import { snapshotProfile } from '../../../lib/participants';
import { SubmissionPanel } from './submission-panel';
import { registrationReadiness } from '../../../server/participants/readiness';
import { listEntries } from '../../../server/entries';
export default async function RegistrationPage({
  params,
}: {
  params: Promise<{ registrationId: string }>;
}) {
  const session = await authentication().api.getSession({
    headers: await headers(),
  });
  if (!session) redirect('/login?returnTo=/registrations');
  let registration;
  try {
    registration = await registrationDetail(
      session.user,
      (await params).registrationId,
    );
  } catch (error) {
    if (error instanceof AccessError && error.status === 404) notFound();
    if (error instanceof AccessError && error.status === 403)
      redirect('/account');
    throw error;
  }
  const config = editionSchema.parse(registration.configurationSnapshot),
    snapshot = snapshotProfile(registration.profileSnapshot);
  const entries = await listEntries(session.user, registration.id);
  const readiness = await registrationReadiness(session.user, registration.id);
  return (
    <main className="platform registration-detail">
      <nav className="actions">
        <Link href="/">Home</Link>
        <Link href="/registrations">Le tue iscrizioni</Link>
        <Link href="/account/profile">Il tuo profilo</Link>
      </nav>
      <h1>{config.name}</h1>
      <section
        className="publication-feedback"
        aria-label="Riepilogo iscrizione"
      >
        <h2>Riepilogo iscrizione</h2>
        <p>
          Concorso: <strong>{registration.contestName}</strong> · Edizione:{' '}
          <strong>{config.name}</strong>
        </p>
        <p>
          Organizzazione destinataria:{' '}
          <strong>{registration.organizationName}</strong>. L’organizzatore può
          vedere i contenuti salvati della tua iscrizione.
        </p>
        <p>
          Per informazioni:{' '}
          <a href={`mailto:${registration.contactEmail}`}>
            {registration.contactEmail}
          </a>
          .
        </p>
        <p>
          Gli esiti dell’esame amministrativo delle singole opere saranno
          disponibili qui e nel tuo account.
        </p>
        {registration.receiptStatus && (
          <p>
            {registration.receiptStatus === 'completed'
              ? `Email di apertura della bozza inviata a ${snapshot.email}.`
              : registration.receiptStatus === 'failed'
                ? 'Email di apertura della bozza non inviata; i contenuti sono salvati.'
                : `Email di apertura della bozza in preparazione per ${snapshot.email}.`}
          </p>
        )}
      </section>
      <p>Email dell’iscrizione: {snapshot.email}</p>
      <SubmissionPanel
        key={registration.id}
        registration={{
          id: registration.id,
          version: registration.version,
          status: registration.status,
          editable: registration.editable,
          profile: snapshot.profile,
        }}
        configuration={config}
        entries={entries}
        initial={readiness}
      >
        <AdmissionNotices
          key={registration.id}
          registrationId={registration.id}
        />
      </SubmissionPanel>
      <section>
        <h2>Documenti dell’iscrizione</h2>
        <p>
          Versione {registration.editionVersion} · Regolamento accettato il{' '}
          {registration.regulationsAcceptedAt.toLocaleString('it-IT')} ·
          Informativa letta il{' '}
          {registration.privacyAcknowledgedAt.toLocaleString('it-IT')}
        </p>
        <details>
          <summary>Regolamento</summary>
          <p className="document-text">{config.regulations}</p>
        </details>
        <details>
          <summary>Informativa privacy</summary>
          <p className="document-text">{config.privacy}</p>
        </details>
      </section>
    </main>
  );
}
