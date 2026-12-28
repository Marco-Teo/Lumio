'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { registrationReadiness } from '../../../server/participants/readiness';
import type { listEntries } from '../../../server/entries';
import type { EditionConfiguration } from '../../../lib/competitions';
import type { ParticipantProfile } from '../../../lib/participants';
import { submissionReceiptSchema } from '../../../lib/registration-submission';
import { useVisibleRefresh } from '../../../lib/use-visible-refresh';
import { RegistrationEditor } from './editor';
import { EntriesEditor } from './entries-editor';

type Readiness = Awaited<ReturnType<typeof registrationReadiness>>;
type Receipt = Readiness['submission']['receipt'];
const photoLabels = {
  ready: 'Verifica tecnica completata',
  pending: 'Verifica tecnica in corso',
  failed: 'Elaborazione non riuscita',
  rejected: 'Fotografia tecnicamente rifiutata',
  missing_revision: 'Fotografia da completare',
  missing_processing: 'Verifica tecnica non disponibile',
};

export function SubmissionPanel({
  registration,
  configuration,
  entries,
  initial,
  children,
}: {
  registration: {
    id: string;
    version: number;
    status: string;
    editable: boolean;
    profile: ParticipantProfile;
  };
  configuration: EditionConfiguration;
  entries: Awaited<ReturnType<typeof listEntries>>;
  initial: Readiness;
  children: ReactNode;
}) {
  const [summary, setSummary] = useState(initial);
  const [receipt, setReceipt] = useState<Receipt>(initial.submission.receipt);
  const [fresh, setFresh] = useState(true);
  const [busy, setBusy] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [entriesBusy, setEntriesBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [confirmedToken, setConfirmedToken] = useState('');
  const running = useRef(false),
    sequence = useRef(0);
  const launch = useRef<HTMLButtonElement>(null),
    consent = useRef<HTMLInputElement>(null);
  const base = `/api/registrations/${registration.id}`;
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const response = await fetch(`${base}/readiness`, { cache: 'no-store' });
      if (!response.ok)
        throw new Error(
          response.status === 401
            ? 'Accedi di nuovo per verificare la tua iscrizione.'
            : 'Impossibile aggiornare il riepilogo. Riprova.',
        );
      const data: Readiness = await response.json();
      if (request === sequence.current) {
        setSummary(data);
        if (data.submission.receipt) setReceipt(data.submission.receipt);
        setFresh(true);
      }
      return request === sequence.current ? data : null;
    } catch (e) {
      if (request === sequence.current) {
        setFresh(false);
        setError(e instanceof Error ? e.message : 'Riepilogo non disponibile.');
      }
      return null;
    }
  }, [base]);
  const update = useCallback(() => {
    void refresh();
  }, [refresh]);
  useVisibleRefresh(update, 'lumio:entries-changed');
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  useEffect(() => {
    if (confirm) consent.current?.focus();
  }, [confirm]);
  const photoCount = summary.works.reduce(
    (count, work) => count + work.photos.length,
    0,
  );
  const locked = busy || confirm;
  const canSend =
    fresh &&
    summary.submission.policySupported &&
    summary.submission.canSubmitNow &&
    !receipt &&
    !profileBusy &&
    !entriesBusy;

  async function submit() {
    if (running.current || !canSend || confirmedToken !== summary.contentToken)
      return;
    running.current = true;
    setBusy(true);
    setError('');
    // Discard older in-flight observations before admitting a newer receipt.
    sequence.current++;
    let rejectedMessage: string | null = null;
    try {
      const response = await fetch(`${base}/submission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schemaVersion: 1,
          contentToken: summary.contentToken,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        rejectedMessage =
          typeof data.message === 'string'
            ? data.message
            : 'Invio non riuscito. Aggiorna il riepilogo e riprova.';
        throw new Error(rejectedMessage ?? 'Invio non riuscito.');
      }
      setReceipt(submissionReceiptSchema.parse(data));
      setConfirm(false);
      setConfirmedToken('');
      await refresh();
    } catch {
      // A failed/lost response is not proof of failure: read the authoritative receipt.
      let recovered = false;
      try {
        const response = await fetch(`${base}/submission`, {
          cache: 'no-store',
        });
        if (response.ok) {
          const value = await response.json();
          if (value) {
            setReceipt(submissionReceiptSchema.parse(value));
            recovered = true;
          }
        }
      } catch {
        /* Leave the outcome explicitly uncertain until a server read succeeds. */
      }
      setConfirm(false);
      setConfirmedToken('');
      setError(
        recovered
          ? ''
          : (rejectedMessage ??
              'Connessione interrotta. Verifica lo stato prima di riprovare: una risposta persa potrebbe corrispondere a un invio registrato.'),
      );
      await refresh();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const verifiedWorks = summary.works.filter(
    (work) => work.technicalReady,
  ).length;

  return (
    <>
      <p
        role="status"
        className="registration-progress"
        data-complete={Boolean(receipt) || canSend}
      >
        <strong>
          {receipt
            ? 'Invio registrato.'
            : canSend
              ? 'Pronta per la conferma'
              : summary.submission.policySupported
                ? 'Bozza salvata: invio ancora da confermare.'
                : 'Modalità precedente: invio definitivo non previsto.'}
        </strong>{' '}
        {fresh && !receipt && (
          <span>
            Dati personali{' '}
            {summary.profileComplete ? 'completi' : 'da completare'} ·{' '}
            {summary.works.length === 0
              ? 'Verifica tecnica: nessuna opera'
              : verifiedWorks === 1
                ? `1 opera su ${summary.works.length} ha superato la verifica tecnica`
                : `${verifiedWorks} opere su ${summary.works.length} hanno superato la verifica tecnica`}
          </span>
        )}
        <a href="#submission-heading">
          {receipt
            ? 'Vedi ricevuta'
            : summary.submission.policySupported
              ? 'Vai al riepilogo'
              : 'Vai alla conclusione'}
        </a>
      </p>
      <fieldset
        className="registration-content"
        disabled={locked}
        style={{ minWidth: 0 }}
        onChangeCapture={() => {
          setFresh(false);
          setConfirmedToken('');
        }}
      >
        <legend>
          {receipt ? 'Contenuti inviati' : 'Contenuti dell’iscrizione'}
        </legend>
        <RegistrationEditor
          initial={{
            ...registration,
            editable: registration.editable && !receipt,
          }}
          submitted={Boolean(receipt)}
          onSaved={update}
          onBusyChange={setProfileBusy}
        />
        <EntriesEditor
          registrationId={registration.id}
          configuration={configuration}
          initial={entries}
          editable={registration.editable && !receipt}
          onChanged={update}
          onBusyChange={setEntriesBusy}
        />
      </fieldset>
      {children}
      <section
        className="publication-feedback submission-review"
        data-sent={Boolean(receipt)}
        aria-labelledby="submission-heading"
        aria-busy={busy}
      >
        <h2 id="submission-heading" tabIndex={-1}>
          {receipt ? 'Iscrizione inviata' : 'Concludi la tua iscrizione'}
        </h2>
        {(summary.submission.policySupported || receipt) && (
          <>
            <p>
              Scadenza iscrizioni:{' '}
              {configuration.closesAt ? (
                <time dateTime={configuration.closesAt}>
                  {new Date(configuration.closesAt).toLocaleString('it-IT', {
                    timeZone: 'Europe/Rome',
                  })}{' '}
                  (Europe/Rome)
                </time>
              ) : (
                'Non configurata'
              )}
            </p>
            {receipt && (
              <div className="submission-receipt" role="status">
                <p>
                  Invio registrato il{' '}
                  {new Date(receipt.submittedAt).toLocaleString('it-IT', {
                    timeZone: 'Europe/Rome',
                  })}{' '}
                  (Europe/Rome).
                </p>
                <p style={{ overflowWrap: 'anywhere' }}>
                  Riferimento: {receipt.registrationId}
                </p>
                <p>
                  I contenuti di questa iscrizione sono in sola lettura. L’invio
                  non equivale all’ammissione delle opere.
                </p>
              </div>
            )}
            <div className="submission-facts">
              <p>
                Dati personali:{' '}
                {summary.profileComplete ? 'completi' : 'da completare'}.
              </p>
              <p>
                Opere tecnicamente pronte:{' '}
                <strong>
                  {verifiedWorks} su {summary.works.length}
                </strong>
                .
              </p>
            </div>
            <details>
              <summary>Dettaglio verifiche tecniche</summary>
              <ul>
                {summary.works.map((work) => (
                  <li key={work.id}>
                    <a href={`#entry-${work.id}`}>{work.title}</a>:{' '}
                    {work.technicalReady
                      ? 'opera tecnicamente completa'
                      : 'opera da completare'}
                    .
                    <ul>
                      {work.photos.map((photo) => (
                        <li key={photo.position}>
                          Fotografia {photo.position}:{' '}
                          {photoLabels[photo.status]}.
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </details>
            {!receipt && summary.problems.length > 0 && (
              <div className="submission-tasks">
                <h3>Prima di inviare</h3>
                <ul>
                  {summary.problems.map((problem, index) => (
                    <li key={index}>{problem.message}</li>
                  ))}
                </ul>
              </div>
            )}
            <p>
              Le verifiche tecniche, l’ammissione amministrativa delle opere e
              l’invio definitivo sono fasi distinte. Gli esiti amministrativi
              restano visibili nelle opere.
            </p>
            {!receipt && (
              <p>
                Dopo l’invio definitivo non potrai più modificare i dati e le
                fotografie di questa iscrizione.
              </p>
            )}
          </>
        )}
        {!receipt && !summary.submission.policySupported && (
          <p>
            Questa edizione utilizza la precedente modalità di iscrizione.
            L’invio definitivo non è previsto.
          </p>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {!receipt && summary.submission.policySupported && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError('');
              void refresh();
            }}
          >
            Aggiorna riepilogo
          </button>
        )}
        {!receipt &&
          summary.submission.policySupported &&
          summary.submission.canSubmitNow &&
          !confirm && (
            <button
              className="send-registration"
              ref={launch}
              type="button"
              disabled={!canSend || busy}
              onClick={async () => {
                if (running.current) return;
                running.current = true;
                setBusy(true);
                setError('');
                const current = await refresh();
                if (
                  current?.submission.canSubmitNow &&
                  !current.submission.alreadySubmitted
                ) {
                  setConfirmedToken('');
                  setConfirm(true);
                }
                running.current = false;
                setBusy(false);
              }}
            >
              Vai alla conferma finale
            </button>
          )}
        {confirm && !receipt && (
          <fieldset disabled={busy}>
            <legend>Conferma definitiva</legend>
            <p>
              {configuration.name} · {summary.works.length}{' '}
              {summary.works.length === 1 ? 'opera' : 'opere'} · {photoCount}{' '}
              {photoCount === 1 ? 'fotografia' : 'fotografie'}
            </p>
            <p>
              Il riepilogo riguarda i contenuti salvati sul server. Annulla se
              devi ancora salvare modifiche locali.
            </p>
            <label>
              <input
                ref={consent}
                type="checkbox"
                checked={confirmedToken === summary.contentToken}
                onChange={(e) =>
                  setConfirmedToken(
                    e.target.checked ? summary.contentToken : '',
                  )
                }
              />
              Ho verificato i contenuti salvati e confermo l’invio definitivo.
            </label>
            <div className="actions">
              <button
                type="button"
                disabled={
                  busy || !canSend || confirmedToken !== summary.contentToken
                }
                className="send-registration"
                onClick={() => void submit()}
              >
                {busy ? 'Invio in corso…' : 'Invia definitivamente'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirm(false);
                  setConfirmedToken('');
                  requestAnimationFrame(() =>
                    (
                      launch.current ??
                      document.getElementById('submission-heading')
                    )?.focus(),
                  );
                }}
              >
                Annulla
              </button>
            </div>
          </fieldset>
        )}
        {busy && (
          <p role="status">
            Verifica e invio in corso. Attendi la risposta del server.
          </p>
        )}
      </section>
    </>
  );
}
