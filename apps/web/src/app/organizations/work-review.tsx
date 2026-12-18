'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { z } from 'zod';
import {
  admissionLabels,
  admissionDecisionSchema,
  workReviewsSchema,
  reviewCandidatesSchema,
  type WorkReviews,
} from '../../lib/admissions';
import { JurySettings, type Overview } from './jury-settings';
import { LumioDialog } from '../components/lumio-dialog';
import { ReviewPreview } from './review-preview';

type Candidate = {
  entryId: string;
  entryVersion: number;
  sectionCode: string;
  anonymousCode: string;
  title: string;
  photos: { position: number; revisionId: string }[];
};
type ReviewDraft = {
  token: string;
  decisionVersion: number;
  state: 'admitted' | 'rejected';
  reason: string;
};
function initialDraft(work: WorkReviews['items'][number]): ReviewDraft {
  return {
    token: work.token,
    decisionVersion: work.decisionVersion,
    state:
      work.state === 'rejected' || !work.technicalReady
        ? 'rejected'
        : 'admitted',
    reason: work.reason ?? '',
  };
}
const registrationsSchema = z.object({
  total: z.number(),
  items: z.array(
    z.object({ id: z.string(), createdAt: z.string(), works: z.number() }),
  ),
});
async function request(url: string, body?: unknown) {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      ...(body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    });
  } catch {
    throw new Error(
      'Connessione non disponibile. L’operazione non è confermata: conserva i dati e riprova dopo aver verificato lo stato.',
    );
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      'Risposta del server non leggibile. L’operazione non è confermata: aggiorna lo stato prima di riprovare.',
    );
  }
  if (!response.ok)
    throw new Error(
      data &&
        typeof data === 'object' &&
        'message' in data &&
        typeof data.message === 'string'
        ? data.message
        : 'Operazione non riuscita. Riprova.',
    );
  return data;
}
const technicalErrors: Record<string, string> = {
  FORMAT_NOT_ALLOWED: 'Formato non consentito.',
  FILE_TOO_LARGE: 'File troppo grande.',
  DIMENSIONS_NOT_ALLOWED: 'Dimensioni non consentite.',
  COLOR_PROFILE_NOT_ALLOWED: 'Profilo colore non consentito.',
  UNREADABLE_IMAGE: 'Immagine non leggibile.',
};
export function WorkReview({
  organizationId,
  editionId,
  editionVersion,
  name,
  contestName,
  status,
  closesAt,
  sections,
}: {
  organizationId: string;
  editionId: string;
  editionVersion: number;
  name: string;
  contestName: string;
  status: string;
  closesAt: string | null;
  sections: { code: string; name: string }[];
}) {
  const base = `/api/v1/organizations/${organizationId}/admissions/${editionId}`,
    jury = `/api/v1/organizations/${organizationId}/jury/${editionId}`;
  const [page, setPage] = useState(0),
    [filter, setFilter] = useState('all'),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [candidates, setCandidates] = useState<Candidate[] | null>(null),
    [selected, setSelected] = useState<string[]>([]);
  const pending = useRef(false);
  const [loaded, setLoaded] = useState<{
    key: string;
    data: WorkReviews;
  } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ReviewDraft>>({});
  const [reasonErrors, setReasonErrors] = useState<Record<string, string>>({});
  const [rejection, setRejection] = useState<{
    work: WorkReviews['items'][number];
    draft: ReviewDraft;
  } | null>(null);
  function editDraft(
    work: WorkReviews['items'][number],
    patch: Partial<Pick<ReviewDraft, 'state' | 'reason'>>,
  ) {
    setReasonErrors((old) => ({ ...old, [work.id]: '' }));
    setDrafts((old) => ({
      ...old,
      [work.id]: { ...(old[work.id] ?? initialDraft(work)), ...patch },
    }));
  }
  const [juryState, setJuryState] = useState<Overview | null>(null);
  useEffect(() => {
    let active = true;
    void request(jury)
      .then((body) => {
        if (active) setJuryState(body as Overview);
      })
      .catch((e) => {
        if (active)
          setError(
            e instanceof Error ? e.message : 'Stato giuria non disponibile.',
          );
      });
    return () => {
      active = false;
    };
  }, [jury, refresh]);
  const [registrationPage, setRegistrationPage] = useState(0),
    [registrationId, setRegistrationId] = useState<string | null>(null),
    [registrations, setRegistrations] = useState<z.infer<
      typeof registrationsSchema
    > | null>(null);
  const listKey = `${base}?page=${page}&filter=${filter}${registrationId ? `&registrationId=${encodeURIComponent(registrationId)}` : ''}`;
  const data = loaded?.key === listKey ? loaded.data : null;
  useEffect(() => {
    let active = true;
    void request(`${base}?operation=registrations&page=${registrationPage}`)
      .then((body) => {
        if (active) setRegistrations(registrationsSchema.parse(body));
      })
      .catch((e) => {
        if (active)
          setError(
            e instanceof Error ? e.message : 'Iscrizioni non disponibili.',
          );
      });
    return () => {
      active = false;
    };
  }, [base, registrationPage, refresh]);
  useEffect(() => {
    const abort = new AbortController();
    void fetch(listKey, {
      signal: abort.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok)
          throw new Error(
            'Impossibile caricare le opere. Verifica accesso e MFA.',
          );
        if (!abort.signal.aborted) {
          const result = workReviewsSchema.parse(body);
          setLoaded({ key: listKey, data: result });
          setDrafts((old) => {
            const next = { ...old };
            for (const work of result.items)
              if (!next[work.id]) next[work.id] = initialDraft(work);
            return next;
          });
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted)
          setError(
            e instanceof Error ? e.message : 'Caricamento non riuscito.',
          );
      });
    return () => abort.abort();
  }, [listKey, refresh]);
  async function perform(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Connessione non disponibile. Nessun salvataggio confermato.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function saveDecision(
    work: WorkReviews['items'][number],
    draft: ReviewDraft,
  ) {
    const { reason, ...decision } = draft;
    await request(base, {
      entryId: work.id,
      ...decision,
      ...(draft.state === 'rejected' ? { reason } : {}),
    });
    setDrafts((old) => {
      const next = { ...old };
      delete next[work.id];
      return next;
    });
    setMessage('Decisione salvata. La notifica è disponibile al partecipante.');
    setCandidates(null);
    setSelected([]);
  }
  return (
    <>
      <nav className="actions" aria-label="Percorso">
        <Link href="/organizations">Le tue organizzazioni</Link>
        <Link href={`/organizations/${organizationId}#organization-contests`}>
          {contestName} — Concorsi ed edizioni
        </Link>
      </nav>
      <h1>{name} — Iscrizioni e opere</h1>
      <p>
        Verifica tecnica, ammissione amministrativa e selezione per la giuria
        sono passaggi distinti. Ammettere un’opera non la inserisce
        automaticamente nel manifest.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <section
        className="panel edition-checks"
        aria-label="Checklist operativa"
      >
        <h2>Percorso dell’edizione</h2>
        <ol>
          <li>
            Configurazione e pubblicazione:{' '}
            {status === 'published'
              ? 'completato'
              : status === 'archived'
                ? 'edizione archiviata'
                : 'da completare dalla configurazione'}
            .
          </li>
          <li>
            Iscrizioni:{' '}
            {data
              ? {
                  unconfigured: 'date da configurare',
                  upcoming: 'non ancora aperte',
                  open: 'aperte',
                  closed: 'chiuse',
                }[data.registrationState]
              : 'caricamento'}
            ;{' '}
            {closesAt
              ? `scadenza ${new Date(closesAt).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })} (Europe/Rome)`
              : 'date da configurare'}
            . Il server verifica la chiusura prima del congelamento.
          </li>
          <li>
            Elaborazione tecnica:{' '}
            {data
              ? `${data.counts.technical} opere incomplete o con verifiche non superate su ${data.counts.total}`
              : 'caricamento'}
            .
          </li>
          <li>
            Ammissione:{' '}
            {data
              ? `${data.counts.admitted} ammesse, ${data.counts.pending} da esaminare, ${data.counts.rejected} rifiutate`
              : 'caricamento'}
            .
            {!!data?.counts.historicalFrozen &&
              ` ${data.counts.historicalFrozen} opere nel manifest storico: nessuna ammissione retroattiva richiesta.`}
          </li>
          <li>
            <a href="#manifest-selection">Selezione manuale e congelamento</a>:
            {juryState?.preparation.frozen
              ? 'completato'
              : data?.registrationState === 'closed'
                ? 'da completare'
                : 'non ancora disponibile: attendi la chiusura delle iscrizioni'}
            .
          </li>
          <li>
            <a href="#jury-preparation">Copie private</a>:{' '}
            {juryState?.preparation.complete
              ? 'completato'
              : juryState?.preparation.frozen
                ? 'da completare'
                : 'non ancora disponibile: congela la selezione'}
            .
          </li>
          <li>
            <a href="#jury-preparation">Inviti e incarichi</a>:{' '}
            {juryState
              ? `${juryState.assignments.filter((a) => !a.revoked && a.invitationId).length} incarichi accettati attivi; ${juryState.invitations.filter((i) => i.status === 'pending').length} inviti in attesa`
              : 'caricamento'}
            .{' '}
            {juryState &&
            !juryState.assignments.some((a) => !a.revoked && a.invitationId)
              ? 'Da completare.'
              : ''}
          </li>
          <li>
            <a href="#jury-preparation">Calendario</a>:{' '}
            {juryState?.calendar ? 'configurato (completato)' : 'da completare'}
            . Il calendario non concede da solo accesso alle opere.
          </li>
          <li>
            <a href="#jury-preparation">Rilascio immagini</a>:{' '}
            {juryState?.preparation.released
              ? 'completato'
              : juryState?.preparation.complete && juryState.calendar
                ? 'da completare'
                : 'non ancora disponibile: completa copie e calendario'}
            .
          </li>
        </ol>
      </section>
      <button disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
        Aggiorna dati dal server
      </button>
      <section className="panel" aria-label="Iscrizioni dell’edizione">
        <h2>Iscrizioni dell’edizione</h2>
        <p>
          Riferimenti e numero di opere; nessun dato anagrafico necessario alla
          valutazione.
        </p>
        {registrations?.items.map((reg) => (
          <div className="actions review-registration" key={reg.id}>
            <span>
              Iscrizione {reg.id} · {reg.works} opere
            </span>
            <button
              onClick={() => {
                setRegistrationId(reg.id);
                setPage(0);
              }}
            >
              Mostra opere di questa iscrizione
            </button>
          </div>
        ))}
        <div className="actions">
          <button
            disabled={registrationPage === 0}
            onClick={() => setRegistrationPage((p) => p - 1)}
          >
            Iscrizioni precedenti
          </button>
          <button
            disabled={
              !registrations ||
              (registrationPage + 1) * 20 >= registrations.total
            }
            onClick={() => setRegistrationPage((p) => p + 1)}
          >
            Iscrizioni successive
          </button>
          <button
            onClick={() => {
              setRegistrationId(null);
              setPage(0);
            }}
          >
            Mostra tutte le opere
          </button>
        </div>
      </section>
      <label>
        Filtra opere
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
        >
          <option value="all">Tutte</option>
          <option value="pending">Da esaminare</option>
          <option value="admitted">Ammesse</option>
          <option value="rejected">Rifiutate</option>
          <option value="technical">Problemi tecnici o incomplete</option>
        </select>
      </label>
      {data && (
        <p>
          {data.registrations} iscrizioni nell’edizione; {data.total} opere nel
          filtro.
        </p>
      )}
      {data?.items.map((work) => {
        const draft = drafts[work.id] ?? initialDraft(work);
        const stale =
          draft.token !== work.token ||
          draft.decisionVersion !== work.decisionVersion;
        return (
          <article className="panel review-work" key={work.id}>
            <h2>{work.title}</h2>
            <div className="review-facts">
              <p>
                <strong>Ammissione amministrativa</strong> Sezione{' '}
                {work.sectionCode} ·{' '}
                {work.frozen && work.decisionVersion === 0
                  ? 'Nel manifest storico: nessuna ammissione retroattiva richiesta'
                  : admissionLabels[work.state]}
                {work.frozen ? ' · Nel manifest congelato' : ''}
              </p>
              <p data-ready={work.technicalReady}>
                Verifica tecnica:{' '}
                {work.technicalReady ? 'completa' : 'incompleta o non superata'}
                .{' '}
                {work.needsReview
                  ? 'I contenuti sono cambiati: occorre un nuovo esame.'
                  : ''}
              </p>
              <p>
                Invio definitivo:{' '}
                {work.submissionState === 'legacy'
                  ? 'non previsto dalla modalità storica'
                  : work.submissionState === 'submitted'
                    ? 'iscrizione inviata'
                    : work.submissionState === 'pending'
                      ? 'iscrizione non ancora inviata; opera non selezionabile per nuovi manifest'
                      : 'policy non supportata; opera non selezionabile per nuovi manifest'}
                .{' '}
                {work.frozen
                  ? 'Il manifest già congelato resta invariato.'
                  : ''}
              </p>
            </div>
            {work.reason && <p>Motivazione: {work.reason}</p>}
            <section aria-label="Fotografie dell'opera">
              <h3>Fotografie ({work.photos.length})</h3>
              <div className="review-photos">
                {work.photos.map((photo) => (
                  <div key={photo.position}>
                    <p>
                      Fotografia {photo.position}
                      {photo.title ? ` — ${photo.title}` : ''}:{' '}
                      {photo.status === 'ready'
                        ? 'verifica tecnica superata'
                        : photo.status === 'pending'
                          ? 'in elaborazione'
                          : photo.status === 'rejected'
                            ? 'rifiutata tecnicamente'
                            : photo.status === 'failed'
                              ? 'elaborazione non riuscita'
                              : 'mancante'}
                      .{' '}
                      {photo.errorCode &&
                        (technicalErrors[photo.errorCode] ??
                          'Verifica tecnica non superata.')}
                    </p>
                    {photo.status === 'ready' && photo.revisionId && (
                      <ReviewPreview
                        url={`${base}/images/${photo.revisionId}`}
                        position={photo.position}
                      />
                    )}
                  </div>
                ))}
              </div>
            </section>
            <form
              className="decision-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (pending.current) return;
                const valid = admissionDecisionSchema.safeParse({
                  entryId: work.id,
                  ...draft,
                });
                if (!valid.success) {
                  setReasonErrors((old) => ({
                    ...old,
                    [work.id]:
                      'Indica una motivazione del rifiuto, fino a 2000 caratteri.',
                  }));
                  document.getElementById(`${work.id}-reason`)?.focus();
                  return;
                }
                if (draft.state === 'rejected') {
                  setError('');
                  setRejection({
                    work,
                    draft: { ...draft, reason: draft.reason.trim() },
                  });
                } else void perform(() => saveDecision(work, draft));
              }}
            >
              {stale && (
                <p role="alert">
                  I contenuti o la decisione sono cambiati sul server. La
                  modifica locale è conservata: scartala e riesamina i dati
                  prima di salvare.
                </p>
              )}
              {stale && (
                <button
                  type="button"
                  onClick={() => {
                    setReasonErrors((old) => ({ ...old, [work.id]: '' }));
                    setDrafts((old) => {
                      const next = { ...old };
                      delete next[work.id];
                      return next;
                    });
                  }}
                >
                  Scarta la modifica locale e riesamina
                </button>
              )}
              <fieldset
                disabled={
                  busy || stale || work.frozen || status !== 'published'
                }
              >
                <legend>Decisione amministrativa</legend>
                <label>
                  Esito
                  <select
                    name="state"
                    value={draft.state}
                    onChange={(e) =>
                      editDraft(work, {
                        state:
                          e.target.value === 'rejected'
                            ? 'rejected'
                            : 'admitted',
                      })
                    }
                  >
                    <option value="admitted" disabled={!work.technicalReady}>
                      Ammetti
                    </option>
                    <option value="rejected">Rifiuta</option>
                  </select>
                </label>
                {draft.state === 'rejected' && (
                  <label>
                    Motivazione per il partecipante (obbligatoria per il
                    rifiuto)
                    <textarea
                      id={`${work.id}-reason`}
                      aria-invalid={!!reasonErrors[work.id]}
                      aria-describedby={
                        reasonErrors[work.id]
                          ? `${work.id}-reason-error`
                          : undefined
                      }
                      name="reason"
                      maxLength={2000}
                      value={draft.reason}
                      onChange={(e) =>
                        editDraft(work, { reason: e.target.value })
                      }
                    />
                  </label>
                )}
                {draft.state === 'rejected' && reasonErrors[work.id] && (
                  <p
                    id={`${work.id}-reason-error`}
                    className="field-error"
                    role="alert"
                  >
                    {reasonErrors[work.id]}
                  </p>
                )}
                <button type="submit">Salva decisione</button>
              </fieldset>
            </form>
          </article>
        );
      })}
      <div className="actions">
        <button
          disabled={busy || page === 0}
          onClick={() => setPage((p) => p - 1)}
        >
          Precedenti
        </button>
        <span>Pagina {page + 1}</span>
        <button
          disabled={busy || !data || (page + 1) * 20 >= data.total}
          onClick={() => setPage((p) => p + 1)}
        >
          Successive
        </button>
      </div>
      <section className="panel" id="manifest-selection">
        <h2>Selezione per la giuria</h2>
        <p>
          Dopo la scadenza, seleziona esplicitamente le opere ammesse. Il
          congelamento è unico per edizione e non consente aggiunte successive.
        </p>
        <button
          disabled={
            busy ||
            status !== 'published' ||
            !juryState ||
            juryState.preparation.frozen ||
            data?.registrationState !== 'closed'
          }
          onClick={() =>
            void perform(async () => {
              setCandidates(
                reviewCandidatesSchema.parse(
                  await request(
                    `${jury}?operation=candidates&editionVersion=${editionVersion}`,
                  ),
                ),
              );
              setSelected([]);
            })
          }
        >
          Carica opere selezionabili
        </button>
        {candidates?.map((c) => (
          <label key={c.entryId}>
            <input
              type="checkbox"
              checked={selected.includes(c.entryId)}
              onChange={(e) =>
                setSelected((old) =>
                  e.target.checked
                    ? [...old, c.entryId]
                    : old.filter((id) => id !== c.entryId),
                )
              }
            />
            {c.title} — Sezione {c.sectionCode} — codice opera {c.anonymousCode}
          </label>
        ))}
        {candidates?.length === 0 && (
          <p>
            Nessuna opera selezionabile: servono opere complete, con verifiche
            tecniche superate, ammissione valida sui contenuti correnti e,
            quando previsto, iscrizione definitivamente inviata.
          </p>
        )}
        {candidates && (
          <button
            className="final-action"
            disabled={busy || !selected.length}
            onClick={() => {
              const chosen = candidates.filter((c) =>
                selected.includes(c.entryId),
              );
              if (
                !window.confirm(
                  `Congelare ${chosen.length} opere nelle sezioni ${[...new Set(chosen.map((c) => c.sectionCode))].join(', ')}? Le revisioni e le decisioni selezionate diventeranno immutabili. Non potrai aggiungere altre opere al manifest. Nessuna immagine sarà automaticamente rilasciata.`,
                )
              )
                return;
              void perform(async () => {
                await request(jury, {
                  operation: 'freezeSelection',
                  data: {
                    editionVersion,
                    selection: chosen.map(
                      ({ entryId, entryVersion, photos }) => ({
                        entryId,
                        entryVersion,
                        photos,
                      }),
                    ),
                  },
                });
                setCandidates(null);
                setSelected([]);
                setMessage(
                  'Manifest congelato. Ora puoi preparare le copie private.',
                );
              });
            }}
          >
            Congela selezione
          </button>
        )}
      </section>
      <div id="jury-preparation">
        {rejection && (
          <LumioDialog
            title="Conferma rifiuto"
            closeLabel="Annulla"
            busy={busy}
            onClose={() => setRejection(null)}
          >
            <p>
              Rifiutare l’opera «{rejection.work.title}»? Il partecipante
              riceverà una notifica con questa motivazione.
            </p>
            <p className="rejection-reason">{rejection.draft.reason}</p>
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await saveDecision(rejection.work, rejection.draft);
                  setRejection(null);
                })
              }
            >
              {busy ? 'Salvataggio in corso…' : 'Conferma rifiuto'}
            </button>
          </LumioDialog>
        )}
        <JurySettings
          refreshToken={refresh}
          organizationId={organizationId}
          editionId={editionId}
          editionVersion={editionVersion}
          status={status}
          sections={sections}
          onUpdated={() => setRefresh((n) => n + 1)}
        />
      </div>
    </>
  );
}
