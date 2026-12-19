import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { authentication } from '../../server/auth';
import { myRegistrations } from '../../server/participants';
import { registrationReadiness } from '../../server/participants/readiness';
import { ContestCover } from '../components/contest-cover';
import { Icon } from '../components/ui-icon';
import { contestCoverUrl } from '../../lib/contest-cover';
export default async function RegistrationsPage() {
  const session = await authentication().api.getSession({
    headers: await headers(),
  });
  if (!session) redirect('/login?returnTo=/registrations');
  if (!session.user.emailVerified)
    return (
      <main>
        <Link href="/account">Il tuo account</Link>
        <p>Verifica la tua email per continuare.</p>
      </main>
    );
  const registrations = await myRegistrations(session.user);

  const cards = await Promise.all(
    registrations.map(async (registration) => {
      const { submission, availability, profileComplete, works } =
        await registrationReadiness(session.user, registration.id);
      const sent = submission.alreadySubmitted;
      const ready = submission.canSubmitNow;
      const active =
        availability.window === 'open' &&
        availability.organizationActive &&
        availability.editionPublished;
      const label = sent
        ? 'Iscrizione inviata'
        : ready
          ? 'Pronta per la conferma'
          : !active
            ? availability.window === 'closed'
              ? 'Iscrizioni chiuse'
              : 'Iscrizioni non aperte'
            : !profileComplete
              ? 'Dati personali da completare'
              : submission.policySupported
                ? 'In preparazione'
                : 'Invio definitivo non previsto';
      const action = sent
        ? 'Vedi ricevuta'
        : ready
          ? 'Verifica e conferma'
          : !active
            ? 'Consulta iscrizione'
            : !profileComplete
              ? 'Continua iscrizione'
              : 'Apri bozza';
      return { registration, sent, ready, active, label, action, works };
    }),
  );
  return (
    <main className="platform participant-page">
      <nav className="actions">
        <Link href="/">Home</Link>
        <Link href="/account">Il tuo account</Link>
        <Link href="/editions">Edizioni pubblicate</Link>
      </nav>
      <div className="page-heading">
        <p className="eyebrow">IL TUO SPAZIO</p>
        <h1>Le mie iscrizioni</h1>
        <p className="page-description">
          Riprendi le tue iscrizioni e controlla le scadenze.
        </p>
      </div>
      {!registrations.length && (
        <p>
          Non hai ancora iniziato un’iscrizione.{' '}
          <Link href="/editions">Scopri le edizioni pubblicate</Link>.
        </p>
      )}
      {cards.map(
        ({ registration, sent, ready, active, label, action, works }) => (
          <article key={registration.id} className="registration-card">
            <ContestCover
              alt={'Copertina di ' + registration.contestName}
              src={contestCoverUrl(
                registration.contestId,
                registration.coverVersion,
              )}
            />
            <div className="registration-card-content">
              <h2>
                <Link href={`/registrations/${registration.id}`}>
                  {registration.contestName}
                </Link>
              </h2>
              <p className="card-subtitle">
                {registration.editionName} · {registration.organizationName}
              </p>
              <p className="registration-stage" data-complete={sent || ready}>
                {label}
              </p>
              {works.length > 0 && (
                <p className="field-hint">
                  Opere tecnicamente pronte:{' '}
                  {works.filter((work) => work.technicalReady).length} su{' '}
                  {works.length}
                </p>
              )}
              <div className="card-bottom">
                <p className="deadline">
                  <Icon name="calendar" size={18} />
                  Scadenza{' '}
                  {new Date(registration.closesAt).toLocaleDateString('it-IT')}
                </p>
                <Link
                  className={`button-link ${active && !sent ? '' : 'secondary'}`}
                  href={`/registrations/${registration.id}${ready || sent ? '#submission-heading' : ''}`}
                >
                  {action}
                  <Icon name="arrow" size={18} />
                </Link>
              </div>
            </div>
          </article>
        ),
      )}
    </main>
  );
}
