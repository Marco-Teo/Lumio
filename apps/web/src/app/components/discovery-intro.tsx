import Link from 'next/link';
import { Icon } from './ui-icon';
import { ClosingContests } from './closing-contests';
import type { EditionSummary } from '../../server/participants';

export function DiscoveryIntro({
  catalog,
  empty,
  fallback,
  editions,
  now,
}: {
  catalog: boolean;
  empty: boolean;
  fallback?: EditionSummary;
  editions: EditionSummary[];
  now: number;
}) {
  return (
    <div className="discovery-intro">
      <div className="discovery-copy">
        <p className="eyebrow">
          {catalog ? 'LUMIO · CONCORSI FOTOGRAFICI' : 'Concorsi fotografici'}
        </p>
        <h1>
          La tua fotografia,
          <br />
          il prossimo concorso.
        </h1>
        <p className="discovery-description">
          Scopri i concorsi fotografici, consulta il regolamento e partecipa con
          Lumio.
        </p>
        <div className="actions">
          <Link
            className="button-link"
            href={catalog ? '#concorsi' : '/editions'}
          >
            Esplora i concorsi <Icon name="arrow" size={18} />
          </Link>
        </div>
      </div>
      {empty ? (
        <section className="closing-contests" aria-label="Concorsi in scadenza">
          <div className="home-fallback">
            <h2>Concorsi da scoprire</h2>
            <p>Non ci sono ancora edizioni pubblicate.</p>
            <Link href="/editions#concorsi">Vai al catalogo</Link>
          </div>
        </section>
      ) : (
        <ClosingContests
          editions={editions}
          initialNow={now}
          home={!catalog}
          fallback={fallback}
        />
      )}
    </div>
  );
}
export function ParticipationSteps() {
  return (
    <section
      className="participation-steps"
      aria-labelledby="participation-title"
    >
      <h2 id="participation-title">Come partecipare</h2>
      <p>Dalla scoperta del concorso alla tua iscrizione.</p>
      <ol>
        <li>
          <span aria-hidden="true">01</span>
          <div>
            <h3>Scegli il concorso</h3>
            <p>
              Esplora i temi, le sezioni e il regolamento dell’edizione che ti
              interessa.
            </p>
          </div>
        </li>
        <li>
          <span aria-hidden="true">02</span>
          <div>
            <h3>Completa il profilo</h3>
            <p>
              Crea il tuo account e inserisci i dati necessari per partecipare.
            </p>
          </div>
        </li>
        <li>
          <span aria-hidden="true">03</span>
          <div>
            <h3>Inizia l’iscrizione</h3>
            <p>
              Apri la tua iscrizione e segui le indicazioni dell’edizione per i
              prossimi passi.
            </p>
          </div>
        </li>
      </ol>
    </section>
  );
}
