import Link from 'next/link';
import { publishedEditions, closingEditions } from '../../server/participants';
import { contestCoverUrl } from '../../lib/contest-cover';
import { ContestCover } from '../components/contest-cover';
import { ClosingContests } from '../components/closing-contests';
import { ParticipationSteps } from '../components/discovery-intro';
import { Icon } from '../components/ui-icon';
import { enrollmentState, labels } from './status';
export const dynamic = 'force-dynamic';
export default async function EditionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, editions, closing] = await Promise.all([
    searchParams,
    publishedEditions(),
    closingEditions(),
  ]);
  const q = typeof params.q === 'string' ? params.q.trim() : '';
  const state =
    typeof params.stato === 'string' && Object.hasOwn(labels, params.stato)
      ? params.stato
      : '';
  const order = params.ordine === 'nome' ? 'nome' : 'scadenza';
  const now = Date.now();
  const results = editions.filter(
    (e) =>
      (!state || state === enrollmentState(e, now)) &&
      [e.name, e.organizationName, e.contestName].some((value) =>
        value.toLocaleLowerCase('it').includes(q.toLocaleLowerCase('it')),
      ),
  );
  results.sort((a, b) => {
    if (order === 'nome')
      return a.contestName.localeCompare(b.contestName, 'it');
    const x = Date.parse(a.closesAt),
      y = Date.parse(b.closesAt);
    if (x <= now && y <= now) return y - x;
    return Number(x <= now) - Number(y <= now) || x - y;
  });
  return (
    <main className="discovery-page public-editions">
      <h1 id="concorsi">Concorsi da scoprire</h1>
      {editions.length > 0 && (
        <form
          className="catalog-tools"
          action="/editions"
          method="get"
          role="search"
          key={JSON.stringify([q, state, order])}
        >
          <label>
            Cerca
            <input
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Concorso, edizione o organizzatore"
            />
          </label>
          <label>
            Iscrizioni
            <select name="stato" defaultValue={state}>
              <option value="">Tutte</option>
              <option value="aperte">Aperte</option>
              <option value="future">In apertura</option>
              <option value="chiuse">Chiuse</option>
            </select>
          </label>
          <label>
            Ordina per
            <select name="ordine" defaultValue={order}>
              <option value="scadenza">Scadenza</option>
              <option value="nome">Nome</option>
            </select>
          </label>
          <button type="submit">Cerca</button>
        </form>
      )}
      <p className="catalog-total">
        {!editions.length
          ? 'Non ci sono ancora edizioni pubblicate.'
          : results.length === 0
            ? 'Nessuna edizione corrisponde alla ricerca.'
            : results.length === 1
              ? '1 edizione'
              : results.length + ' edizioni'}{' '}
        {(state || q || order === 'nome') && (
          <Link href="/editions">Azzera filtri</Link>
        )}
      </p>
      <div className="catalog-grid">
        {results.map((e, i) => {
          const status = enrollmentState(e, now);
          return (
            <article className="edition-card" key={e.editionId}>
              {e.coverVersion && (
                <ContestCover
                  src={contestCoverUrl(e.contestId, e.coverVersion)}
                  alt={'Copertina di ' + e.contestName}
                  featured={i === 0}
                />
              )}
              <div>
                <p className="catalog-date">
                  <span data-state={status}>{labels[status]}</span>
                  <span>
                    {status === 'future' ? 'Apertura' : 'Scadenza'}{' '}
                    {new Date(
                      status === 'future' ? e.opensAt : e.closesAt,
                    ).toLocaleDateString('it-IT', { dateStyle: 'medium' })}
                  </span>
                </p>
                <h2 className="public-contest-name">
                  <Link href={'/editions/' + e.editionId}>{e.contestName}</Link>
                </h2>
                <p>
                  {e.organizationName} · {e.name}
                </p>
                <Link
                  className="text-action"
                  href={'/editions/' + e.editionId}
                  aria-label={
                    "Scopri l'edizione " + e.contestName + ' · ' + e.name
                  }
                >
                  Scopri l’edizione <Icon name="arrow" size={17} />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
      <details className="catalog-guide">
        <summary>Concorsi in scadenza e come partecipare</summary>
        <ClosingContests editions={closing} initialNow={now} />
        <ParticipationSteps />
        <Link href="#concorsi">Esplora i concorsi</Link>
      </details>
    </main>
  );
}
