'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  votingOverviewSchema,
  votingMethodLabel,
  votingCalendarLabels,
  type VotingOverview,
} from '../../lib/jury-voting-administration';

export function VotingSettings({
  base,
  refreshToken,
}: {
  base: string;
  refreshToken: unknown;
}) {
  const [data, setData] = useState<VotingOverview | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const mounted = useRef(false);
  const observation = useRef(0);
  const request = useCallback(
    async (body?: unknown) => {
      const response = await fetch(body ? base : `${base}?operation=voting`, {
        cache: 'no-store',
        ...(body
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {}),
      });
      let value: unknown;
      try {
        value = await response.json();
      } catch {
        throw new Error(
          'Risposta del server non valida. Operazione non confermata: rileggi lo stato prima di riprovare.',
        );
      }
      if (!response.ok) {
        // Only the existing administrative endpoint's sanitized message is exposed.
        throw new Error(
          value &&
            typeof value === 'object' &&
            'message' in value &&
            typeof value.message === 'string'
            ? value.message
            : 'Stato delle votazioni non disponibile.',
        );
      }
      const parsed = votingOverviewSchema.safeParse(value);
      if (!parsed.success)
        throw new Error(
          'Risposta del server non valida. Operazione non confermata: rileggi lo stato prima di riprovare.',
        );
      return parsed.data;
    },
    [base],
  );
  useEffect(() => {
    mounted.current = true;
    let active = true;
    const revision = ++observation.current;
    void request()
      .then((value) => {
        if (active && revision === observation.current && !pending.current) {
          setData(value);
          setChecked(false);
          setError('');
        }
      })
      .catch(() => {
        if (active && revision === observation.current && !pending.current)
          setError('Impossibile leggere lo stato delle votazioni. Riprova.');
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [request, refreshToken]);
  async function perform() {
    if (pending.current || !data || !checked) return;
    pending.current = true;
    ++observation.current;
    setBusy(true);
    setError('');
    setMessage('');
    const confirming = !data.confirmedAt;
    try {
      const value = await request({
        operation: confirming ? 'confirmVoting' : 'activateVoting',
        data: confirming
          ? { editionVersion: data.editionVersion, contract: 'score-1-5-v1' }
          : { editionVersion: data.editionVersion, rulesId: data.rulesId },
      });
      if (mounted.current) {
        ++observation.current;
        setData(value);
        setChecked(false);
        setMessage(
          confirming
            ? 'Regole confermate dal server.'
            : 'Attivazione confermata dal server. L’accesso al voto resta soggetto al calendario e alle autorizzazioni.',
        );
      }
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof Error && !(cause instanceof TypeError)
            ? cause.message
            : 'Operazione non confermata. Rileggi lo stato prima di riprovare: le richieste ripetute non duplicano la conferma o l’attivazione.',
        );
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const enabled =
    data &&
    (data.confirmedAt ? data.canActivate : data.canConfirm) &&
    !data.activatedAt;
  return (
    <section aria-label="Gestione delle votazioni" className="stack">
      <h4>Regole e attivazione delle votazioni</h4>
      {data && (
        <>
          <p>
            Metodo configurato:{' '}
            <strong>{votingMethodLabel(data.configuredMethod)}</strong>.
            Soltanto il contratto <strong>score-1-5-v1</strong> è operativo.
          </p>
          <p>
            {data.manifestFrozen
              ? `Manifest congelato: ${votingMethodLabel(data.manifestMethod)}.`
              : 'Manifest non ancora congelato.'}{' '}
            {data.released
              ? 'Fotografie rilasciate alla giuria.'
              : 'Fotografie non ancora rilasciate.'}
          </p>
          {data.manifestFrozen && !data.compatible && (
            <p>
              Modalità del manifest non supportata: conferma e attivazione non
              disponibili. Nessuna conversione automatica.
            </p>
          )}
          <p>
            Regole:{' '}
            <strong>
              {data.confirmedAt ? 'Confermate e immutabili' : 'Da confermare'}
            </strong>
            . Votazione:{' '}
            <strong>{data.activatedAt ? 'Attivata' : 'Non attivata'}</strong>.
          </p>
          <p>
            {votingCalendarLabels[data.calendarState]}.{' '}
            {data.calendarState === 'open' &&
            data.activatedAt &&
            data.editionStatus === 'published' &&
            data.manifestFrozen &&
            data.released &&
            data.compatible
              ? 'Votazione in corso per i giurati autorizzati.'
              : 'La sola apertura del calendario non attiva la votazione.'}
          </p>
          {data.editionStatus !== 'published' && (
            <p>
              {data.editionStatus === 'archived'
                ? 'Edizione archiviata'
                : 'Edizione in bozza'}
              : votazione non disponibile.
            </p>
          )}
          {data.startsAt && data.endsAt && (
            <p>
              {new Intl.DateTimeFormat('it-IT', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: data.timeZone ?? 'UTC',
              }).format(new Date(data.startsAt))}{' '}
              —{' '}
              {new Intl.DateTimeFormat('it-IT', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: data.timeZone ?? 'UTC',
              }).format(new Date(data.endsAt))}{' '}
              ({data.timeZone}).
            </p>
          )}
          <ul>
            <li>
              Punteggio intero da 1 a 5, senza valore iniziale automatico.
            </li>
            <li>
              Un voto per opera; un voto complessivo per l’intero portfolio.
            </li>
            <li>
              Astensione esplicita, modifica e ritiro durante la finestra
              autorizzata.
            </li>
            <li>
              Valutazioni riservate: nessuna visibilità dei voti degli altri
              giurati o dei punteggi individuali per l’organizzatore.
            </li>
          </ul>
          {!data.confirmedAt && (
            <p>
              Dopo la conferma non potrai più modificare le regole di voto per
              le opere selezionate. La conferma non attiva la votazione né rende
              le fotografie disponibili alla giuria.
            </p>
          )}
          {data.confirmedAt && !data.activatedAt && (
            <p>
              L’attivazione è distinta dalla conferma e dal rilascio delle
              fotografie. I giurati potranno votare soltanto nella finestra
              autorizzata e con tutti i requisiti di accesso.
            </p>
          )}
          {enabled ? (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  onChange={(event) => setChecked(event.target.checked)}
                />
                {data.confirmedAt
                  ? 'Confermo di voler attivare la votazione'
                  : 'Ho letto e confermo le regole immutabili'}
              </label>
              <button
                type="button"
                disabled={!checked || busy}
                onClick={() => void perform()}
              >
                {busy
                  ? 'Operazione in corso…'
                  : data.confirmedAt
                    ? 'Attiva la votazione'
                    : 'Conferma le regole'}
              </button>
            </>
          ) : (
            !data.activatedAt &&
            data.compatible && (
              <p>
                Completa i prerequisiti: edizione pubblicata, iscrizioni chiuse
                e manifest compatibile; per l’attivazione servono anche regole
                confermate, fotografie rilasciate e calendario non concluso.
              </p>
            )
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={() => {
          const revision = ++observation.current;
          void request()
            .then((value) => {
              if (
                !mounted.current ||
                revision !== observation.current ||
                pending.current
              )
                return;
              setData(value);
              setChecked(false);
              setError('');
            })
            .catch(() => {
              if (
                mounted.current &&
                revision === observation.current &&
                !pending.current
              )
                setError('Impossibile rileggere lo stato delle votazioni.');
            });
        }}
      >
        Aggiorna stato votazioni
      </button>
    </section>
  );
}
