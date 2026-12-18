import Link from 'next/link';
import { sectionPhotoRulesLabel } from '../../../lib/fiaf-photo-policy';
import { displayPhotoLimit } from '../../../lib/display-photo-limit';
import { effectivePhotoBytes } from '@lumio/media/limits';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { authentication } from '../../../server/auth';
import { AccessError } from '../../../server/authorization';
import {
  myRegistrations,
  publishedEdition,
  publishedEditions,
} from '../../../server/participants';
import { enrollmentState, labels } from '../status';
import { ContestCover } from '../../components/contest-cover';
import { contestCoverUrl } from '../../../lib/contest-cover';

import { StartRegistration } from './start-registration';
export default async function EditionPage({
  params,
}: {
  params: Promise<{ editionId: string }>;
}) {
  const { editionId } = await params;
  let edition;
  try {
    edition = await publishedEdition(editionId);
  } catch (error) {
    if (error instanceof AccessError && error.status === 404) notFound();
    throw error;
  }
  const cover = (await publishedEditions()).find(
    (e) => e.editionId === editionId,
  );
  const state = enrollmentState(edition.configuration, Date.now());
  const config = edition.configuration;
  const session = await authentication().api.getSession({
    headers: await headers(),
  });
  const existing = session?.user.emailVerified
    ? (await myRegistrations(session.user)).find(
        (row) => row.editionId === editionId,
      )
    : undefined;
  const returnTo = encodeURIComponent(`/editions/${editionId}`);
  return (
    <main className="public-editions public-detail">
      <nav className="actions" aria-label="Catalogo">
        <Link href="/editions">Tutti i concorsi</Link>
      </nav>
      <div className="edition-lead">
        <div>
          <p>{edition.organizationName}</p>
          <h1 className="public-contest-name">{edition.contestName}</h1>
          <h2>{config.name}</h2>
          <p data-state={state}>{labels[state]}</p>
          <dl>
            {[
              ['Apertura', config.opensAt],
              ['Scadenza', config.closesAt],
            ].map(
              ([label, date]) =>
                date && (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {new Date(date).toLocaleString('it-IT', {
                        dateStyle: 'long',
                        timeStyle: 'short',
                      })}
                    </dd>
                  </div>
                ),
            )}
          </dl>
          {existing ? (
            <Link
              className="button-link"
              href={`/registrations/${existing.id}`}
            >
              Apri la tua iscrizione
            </Link>
          ) : state !== 'aperte' ? null : !session ? (
            <p className="edition-access">
              <Link
                className="button-link"
                href={`/login?returnTo=${returnTo}`}
              >
                Accedi
              </Link>
              <Link href={`/register?returnTo=${returnTo}`}>
                Crea un account
              </Link>
            </p>
          ) : !session.user.emailVerified ? (
            <p>Verifica la tua email prima di iscriverti.</p>
          ) : (
            <Link className="button-link" href="#iscrizione">
              Vai all’iscrizione
            </Link>
          )}
        </div>
        {cover?.coverVersion && (
          <ContestCover
            featured
            src={contestCoverUrl(cover.contestId, cover.coverVersion)}
            alt={'Copertina di ' + edition.contestName}
          />
        )}
      </div>
      <div className="edition-reading">
        {config.description && (
          <p className="document-text">{config.description}</p>
        )}
        <section>
          <h2>Sezioni</h2>
          <ul>
            {config.sections.map((section) => (
              <li key={section.code}>
                <strong>{section.name}</strong> —{' '}
                {section.type === 'portfolio'
                  ? `Portfolio da ${section.minImages} a ${section.maxImages} immagini`
                  : 'Fotografia singola'}
                {section.feeCents
                  ? ` · ${(section.feeCents / 100).toFixed(2)} ${config.currency}`
                  : ' · Gratuita'}
                {section.theme && <p>Tema: {section.theme}</p>}
                <p>{section.description}</p>
                {section.specificRules && (
                  <p className="document-text">{section.specificRules}</p>
                )}
                {config.regulatoryPhotoPolicy && (
                  <p>{sectionPhotoRulesLabel(config, section.code)}</p>
                )}
              </li>
            ))}
          </ul>
          {!config.regulatoryPhotoPolicy && (
            <p>
              Formati: {config.imageRules.formats.join(', ').toUpperCase()}.
              Dimensione massima:{' '}
              {displayPhotoLimit(
                effectivePhotoBytes(config.imageRules.maxBytes),
              )}
              .
            </p>
          )}
        </section>
        <section>
          <h2>Regolamento</h2>
          <p className="document-text">{config.regulations}</p>
          <h2>Informativa privacy</h2>
          <p className="document-text">{config.privacy}</p>
          <p>Versione documenti: {edition.version}</p>
        </section>
        {!existing && state === 'aperte' && session?.user.emailVerified && (
          <section id="iscrizione">
            <h2>Iscrizione</h2>
            <StartRegistration
              editionId={editionId}
              editionVersion={edition.version}
            />
          </section>
        )}
      </div>
    </main>
  );
}
