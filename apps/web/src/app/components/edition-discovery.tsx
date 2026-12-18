import Link from 'next/link';
import { publishedEditions, closingEditions } from '../../server/participants';
import { registrationOpen } from '../../lib/participants';
import { contestCoverUrl } from '../../lib/contest-cover';
import { ContestCover } from './contest-cover';
import { Icon } from './ui-icon';
import { DiscoveryIntro, ParticipationSteps } from './discovery-intro';
export async function EditionDiscovery({ home = false }: { home?: boolean }) {
  const [editions, closing] = await Promise.all([
    publishedEditions(),
    closingEditions(),
  ]);
  const now = Date.now();
  const fallback = home
    ? editions.find((item) => item.coverVersion)
    : undefined;
  const featured =
    closing.find((item) => item.coverVersion) ?? fallback ?? closing[0];
  const preview: typeof editions = [];
  if (home) {
    const seen = new Set([featured?.contestId]);
    for (const item of [...closing, ...editions]) {
      if (seen.has(item.contestId)) continue;
      seen.add(item.contestId);
      preview.push(item);
      if (preview.length === 3) break;
    }
    if (!preview.length && featured && !closing.length) preview.push(featured);
  }
  return (
    <main className={home ? 'discovery-page home-discovery' : 'discovery-page'}>
      <DiscoveryIntro
        catalog={!home}
        empty={home && !editions.length}
        editions={closing}
        now={now}
        fallback={fallback}
      />
      {!home && <ParticipationSteps />}
      {(!home || preview.length > 0) && (
        <>
          <div className="discovery-heading" id="concorsi">
            <h2>Concorsi da scoprire</h2>
            {home ? (
              <Link href="/editions">
                Tutte le edizioni <Icon name="arrow" size={17} />
              </Link>
            ) : (
              <p>
                Trova il tema che ti rappresenta. Qui trovi le edizioni
                pubblicate.
              </p>
            )}
          </div>
          {!editions.length && <p>Non ci sono ancora edizioni pubblicate.</p>}
          <div className="edition-grid">
            {(home ? preview : editions).map((edition) => (
              <article className="edition-card" key={edition.editionId}>
                {(!home ||
                  (edition.coverVersion &&
                    edition.contestId !== featured?.contestId)) && (
                  <ContestCover
                    src={contestCoverUrl(
                      edition.contestId,
                      edition.coverVersion,
                    )}
                    alt={home ? `Copertina di ${edition.contestName}` : ''}
                  />
                )}
                <div className="edition-card-content">
                  <h2>
                    <Link href={`/editions/${edition.editionId}`}>
                      {edition.contestName}
                    </Link>
                  </h2>
                  <p className="card-subtitle">
                    {edition.name} · {edition.organizationName}
                  </p>
                  <p
                    className={`badge ${registrationOpen(edition, now) ? 'badge-sage' : 'badge-neutral'}`}
                  >
                    {registrationOpen(edition, now)
                      ? 'Iscrizioni aperte'
                      : new Date(edition.opensAt).getTime() > now
                        ? 'Iscrizioni non ancora aperte'
                        : 'Iscrizioni chiuse'}
                  </p>
                  <p className="edition-dates">
                    {new Date(edition.opensAt).getTime() > now
                      ? 'Apertura il '
                      : 'Iscrizioni fino al '}
                    {new Date(
                      new Date(edition.opensAt).getTime() > now
                        ? edition.opensAt
                        : edition.closesAt,
                    ).toLocaleDateString('it-IT', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                      timeZone: 'Europe/Rome',
                    })}
                  </p>
                  <Link
                    className="text-action"
                    href={`/editions/${edition.editionId}`}
                  >
                    Scopri l’edizione
                    <Icon name="arrow" size={17} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {home && <ParticipationSteps />}
    </main>
  );
}
