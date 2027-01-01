'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  contestSchema,
  editionSchema,
  editionWriteSchema,
  emptyEdition,
  publicationIssues,
  type EditionConfiguration,
} from '../../../lib/competitions';
import { EditionForm } from './edition-form';
import {
  freeSubmissionPolicyId,
  supportsSubmission,
} from '../../../lib/registration-submission';
import { JurySettings } from '../jury-settings';
import { CoverInput } from './cover-input';
import { ContestCover } from '../../components/contest-cover';
import { maxCoverBytes } from '../../../lib/contest-cover';
import { FormField, FormFeedback, FormErrorSummary } from '../form-feedback';
import {
  competitionFormIssues,
  type CompetitionFormIssue,
} from '../../../lib/competition-errors';

type EditionRow = {
  id: string;
  name: string;
  identifier: string;
  status: string;
  version: number;
  revisions: Array<{
    version: number;
    createdAt: string;
    configuration: unknown;
    sectionMandates: { key: string; revision: number }[] | null;
  }>;
};
type ContestRow = {
  id: string;
  name: string;
  slug: string;
  description: string;
  coverVersion: string | null;
  editions: EditionRow[];
};
type ContestInput = { name: string; slug: string; description: string };
function PublicationChecklist({ configuration }: { configuration: unknown }) {
  const parsed = editionWriteSchema.safeParse(configuration);
  const issues = parsed.success
    ? publicationIssues(parsed.data)
    : competitionFormIssues(parsed.error).map(
        (issue) => `${issue.label}: ${issue.message}`,
      );
  if (!issues.length) return null;
  return (
    <aside className="publication-feedback">
      <p>Per pubblicare questa edizione:</p>
      <ul>
        {issues.map((issue) => (
          <li key={issue}>{issue}</li>
        ))}
      </ul>
    </aside>
  );
}
async function call<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers:
      options?.body instanceof FormData
        ? options.headers
        : { 'Content-Type': 'application/json', ...options?.headers },
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      typeof result.message === 'string'
        ? result.message
        : 'Operazione non riuscita',
    );
  return result as T;
}
export function CompetitionConsole({
  organizationId,
}: {
  organizationId: string;
}) {
  const base = `/api/v1/organizations/${organizationId}/contests`;
  const [contests, setContests] = useState<ContestRow[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [contestErrors, setContestErrors] = useState<CompetitionFormIssue[]>(
    [],
  );
  const [editionNotice, setEditionNotice] = useState<{
    id: string;
    text: string;
  } | null>(null);
  const [editingContest, setEditingContest] = useState<{
    id?: string;
    coverVersion?: string | null;
    data: ContestInput;
  }>({ data: { name: '', slug: '', description: '' } });
  const [editingEdition, setEditingEdition] = useState<{
    contestId: string;
    edition?: EditionRow;
    configuration: EditionConfiguration;
  } | null>(null);
  const [history, setHistory] = useState<EditionRow | null>(null);
  const [juryEdition, setJuryEdition] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await call<{ contests: ContestRow[] }>(base);
    setContests(result.contests);
  }, [base]);
  useEffect(() => {
    void load().catch(() => setMessage('Impossibile caricare i concorsi.'));
  }, [load]);
  useEffect(() => {
    if (editingEdition) document.getElementById('edition-editor')?.focus();
  }, [editingEdition]);
  async function perform(
    action: () => Promise<void>,
    success: string,
    editionId?: string,
  ) {
    if (busy) return 'Attendi la fine dell’operazione in corso.';
    setBusy(true);
    setMessage('');
    setEditionNotice(null);
    try {
      await action();
      setMessage(success);
      if (editionId) setEditionNotice({ id: editionId, text: success });
      try {
        await load();
      } catch {
        setMessage(
          `${success} Aggiornamento elenco non riuscito: ricarica la pagina.`,
        );
      }
      return null;
    } catch (error) {
      const text =
        error instanceof Error ? error.message : 'Operazione non riuscita';
      setMessage(text);
      if (editionId) setEditionNotice({ id: editionId, text });
      return text;
    } finally {
      setBusy(false);
    }
  }
  function changeContest(field: keyof ContestInput, value: string) {
    const data = { ...editingContest.data, [field]: value };
    setEditingContest({ ...editingContest, data });
    if (contestErrors.length) {
      const parsed = contestSchema.safeParse(data);
      setContestErrors(
        parsed.success ? [] : competitionFormIssues(parsed.error, 'contest'),
      );
    }
  }
  function resetContest() {
    setCoverFile(null);
    setContestErrors([]);
    setEditingContest({ data: { name: '', slug: '', description: '' } });
  }
  async function saveContest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = contestSchema.safeParse(editingContest.data);
    if (!parsed.success) {
      setContestErrors(competitionFormIssues(parsed.error, 'contest'));
      return;
    }
    setContestErrors([]);
    if (coverFile && coverFile.size > maxCoverBytes) {
      setMessage(
        'L’immagine supera 3 MB. Scegli un file più piccolo o annulla la selezione.',
      );
      return;
    }
    await perform(async () => {
      const saved = await call<ContestRow>(
        editingContest.id ? `${base}/${editingContest.id}` : base,
        {
          method: editingContest.id ? 'PATCH' : 'POST',
          body: JSON.stringify(parsed.data),
        },
      );
      setEditingContest({
        id: saved.id,
        coverVersion: saved.coverVersion,
        data: parsed.data,
      });
      if (coverFile) {
        const form = new FormData();
        form.set('file', coverFile);
        try {
          await call(`${base}/${saved.id}/cover`, {
            method: 'PUT',
            body: form,
          });
        } catch (error) {
          await load();
          throw new Error(
            `Il concorso è salvato, ma l’immagine non è stata caricata. ${error instanceof Error ? error.message : 'Riprova.'}`,
            { cause: error },
          );
        }
      }
      resetContest();
    }, 'Concorso salvato. Ora puoi creare le sue edizioni.');
  }
  return (
    <div className="competition-console">
      <details className="organizer-guide">
        <summary>Come gestire un’edizione</summary>
        <p>
          Configura e pubblica l’edizione. Durante le iscrizioni verifica le
          opere e decidi le ammissioni. Dopo la scadenza seleziona e congela le
          opere, prepara le copie private e rilasciale esplicitamente alla
          giuria.
        </p>
        <p>
          Calendario e inviti si gestiscono per edizione. Gli inviti personali
          ricevuti restano nel tuo account.
        </p>
      </details>
      <p role="status">{message}</p>
      <section
        className="contest-list"
        id="organization-contests"
        tabIndex={-1}
      >
        <h2>Concorsi</h2>
        {contests.length === 0 && <p>Non ci sono ancora concorsi.</p>}
        {contests.map((contest) => (
          <article className="contest-card" key={contest.id}>
            <div className="contest-card-overview">
              {contest.coverVersion && (
                <div className="admin-contest-cover">
                  <ContestCover
                    src={`${base}/${contest.id}/cover?v=${contest.coverVersion}`}
                  />
                </div>
              )}
              <h3>
                <Link
                  className="contest-card-link"
                  href={`#contest-${contest.id}-editions`}
                >
                  {contest.name}
                </Link>
              </h3>
              <p>{contest.description}</p>
              <small>{contest.slug}</small>
              <p>
                Vedi {contest.editions.length}{' '}
                {contest.editions.length === 1 ? 'edizione' : 'edizioni'} ·
                Calendario e inviti giuria
              </p>
            </div>
            <div className="actions">
              <button
                disabled={busy}
                onClick={() => {
                  setCoverFile(null);
                  setContestErrors([]);
                  setEditingContest({
                    id: contest.id,
                    coverVersion: contest.coverVersion,
                    data: {
                      name: contest.name,
                      slug: contest.slug,
                      description: contest.description,
                    },
                  });
                  requestAnimationFrame(() =>
                    document.getElementById('contest-editor')?.focus(),
                  );
                }}
              >
                Modifica concorso
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  setEditingEdition({
                    contestId: contest.id,
                    configuration: {
                      ...emptyEdition('', '', ''),
                      submissionPolicy: { id: freeSubmissionPolicyId },
                    },
                  })
                }
              >
                Nuova edizione
              </button>
            </div>
            <section
              id={`contest-${contest.id}-editions`}
              tabIndex={-1}
              aria-label={`Edizioni di ${contest.name}`}
            >
              {contest.editions.length === 0 && (
                <p>
                  Nessuna edizione per questo concorso. Usa “Nuova edizione” per
                  iniziare.
                </p>
              )}
              {contest.editions.map((edition) => {
                const config = editionSchema.parse(
                  edition.revisions[0].configuration,
                );
                const showSubmission =
                  edition.status === 'draft' &&
                  !config.regulatoryProfile &&
                  config.paymentMode === 'free';
                const legacySubmission =
                  showSubmission && !config.submissionPolicy;
                return (
                  <div
                    key={edition.id}
                    className="edition-row"
                    id={`edition-${edition.id}`}
                  >
                    <h4>
                      {edition.name} — {edition.identifier}
                    </h4>
                    <p className="edition-state" data-state={edition.status}>
                      Stato:{' '}
                      {edition.status === 'draft'
                        ? 'Bozza'
                        : edition.status === 'published'
                          ? 'Pubblicata'
                          : 'Archiviata'}{' '}
                      · Versione {edition.version}
                    </p>
                    <p className="edition-timing">
                      {config.sections.length}{' '}
                      {config.sections.length === 1 ? 'sezione' : 'sezioni'} ·{' '}
                      {config.closesAt
                        ? 'Scadenza ' +
                          new Date(config.closesAt).toLocaleString('it-IT', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: 'Europe/Rome',
                          }) +
                          ' (Roma)'
                        : 'Scadenza da configurare'}
                    </p>
                    {edition.status === 'draft' && (
                      <PublicationChecklist
                        configuration={edition.revisions[0]?.configuration}
                      />
                    )}
                    {showSubmission && (
                      <p>
                        {supportsSubmission(config)
                          ? 'Invio definitivo attivo. Dopo la conferma il partecipante riceve la ricevuta e non può più modificare dati o fotografie.'
                          : legacySubmission
                            ? 'Invio definitivo disattivato. Non ci saranno conferma finale né ricevuta. Puoi riattivarlo in bozza.'
                            : 'Modalità di invio non supportata.'}
                      </p>
                    )}
                    {config.regulatoryProfile && (
                      <p>
                        Configurazione FIAF selezionata — verifiche normative
                        complete non disponibili
                      </p>
                    )}
                    {editionNotice?.id === edition.id && (
                      <p className="publication-feedback">
                        {editionNotice.text}
                      </p>
                    )}
                    <div className="actions">
                      <Link
                        href={`/organizations/${organizationId}/editions/${edition.id}/works`}
                      >
                        Iscrizioni e opere — Preparazione giuria
                      </Link>
                      {edition.status === 'published' && (
                        <Link href={`/editions/${edition.id}`}>
                          Apri pagina pubblica
                        </Link>
                      )}
                      <button
                        type="button"
                        aria-expanded={juryEdition === edition.id}
                        aria-controls={`jury-${edition.id}`}
                        onClick={() =>
                          setJuryEdition(
                            juryEdition === edition.id ? null : edition.id,
                          )
                        }
                      >
                        Calendario e inviti giuria
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          setEditingEdition({
                            contestId: contest.id,
                            edition,
                            configuration: config,
                          });
                          setHistory(null);
                        }}
                      >
                        {edition.status === 'draft'
                          ? 'Configura edizione'
                          : 'Visualizza configurazione'}
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          setHistory(edition);
                          setEditingEdition(null);
                        }}
                      >
                        Versioni salvate
                      </button>
                      {edition.status !== 'archived' && (
                        <button
                          className={
                            edition.status === 'draft'
                              ? 'publish-edition'
                              : 'danger'
                          }
                          disabled={busy}
                          onClick={() => {
                            const status =
                              edition.status === 'draft'
                                ? 'published'
                                : 'archived';
                            if (
                              !window.confirm(
                                status === 'published'
                                  ? legacySubmission
                                    ? 'Pubblicare senza invio definitivo? I partecipanti non dovranno confermare l’iscrizione e non riceveranno la ricevuta finale. La configurazione non sarà più modificabile. Annulla per tornare alla bozza.'
                                    : 'Pubblicare questa edizione? La configurazione non sarà più modificabile. Le iscrizioni saranno disponibili nelle date configurate.'
                                  : 'Archiviare questa edizione?',
                              )
                            )
                              return;
                            void perform(
                              async () => {
                                await call(
                                  `${base}/${contest.id}/editions/${edition.id}`,
                                  {
                                    method: 'PATCH',
                                    body: JSON.stringify({
                                      status,
                                      version: edition.version,
                                    }),
                                  },
                                );
                                setEditingEdition(null);
                              },
                              status === 'published'
                                ? 'Edizione pubblicata correttamente. Ora è visibile in Edizioni pubblicate. La configurazione è bloccata.'
                                : 'Edizione archiviata.',
                              edition.id,
                            );
                          }}
                        >
                          {edition.status === 'draft'
                            ? 'Pubblica edizione'
                            : 'Archivia edizione'}
                        </button>
                      )}
                    </div>
                    {juryEdition === edition.id && (
                      <div id={`jury-${edition.id}`}>
                        <p className="eyebrow">
                          {contest.name} → {edition.name} → Gestione giuria
                        </p>
                        <JurySettings
                          key={`${edition.id}-${edition.version}`}
                          organizationId={organizationId}
                          editionId={edition.id}
                          editionVersion={edition.version}
                          status={edition.status}
                          sections={config.sections}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          </article>
        ))}
      </section>
      <section
        className="panel contest-editor"
        id="contest-editor"
        tabIndex={-1}
      >
        <h2>{editingContest.id ? 'Modifica concorso' : 'Nuovo concorso'}</h2>
        <p className="field-hint">* Campo obbligatorio</p>
        <FormFeedback issues={contestErrors}>
          <form onSubmit={saveContest} noValidate>
            <FormErrorSummary />
            <FormField label="Nome concorso" path="name">
              <input
                required
                minLength={2}
                maxLength={120}
                value={editingContest.data.name}
                onChange={(e) => changeContest('name', e.target.value)}
              />
            </FormField>
            <FormField
              label="Slug concorso"
              path="slug"
              hint="Identificativo breve da 2 a 80 caratteri. Usa lettere minuscole e numeri, con trattini singoli tra le parole. Esempio: luce-naturale."
            >
              <input
                required
                minLength={2}
                maxLength={80}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                value={editingContest.data.slug}
                onChange={(e) => changeContest('slug', e.target.value)}
              />
            </FormField>
            <FormField label="Descrizione concorso" path="description">
              <textarea
                maxLength={5000}
                value={editingContest.data.description}
                onChange={(e) => changeContest('description', e.target.value)}
              />
            </FormField>
            <CoverInput
              key={editingContest.id ?? 'new'}
              file={coverFile}
              busy={busy}
              onChange={setCoverFile}
              existingSrc={
                editingContest.id && editingContest.coverVersion
                  ? `${base}/${editingContest.id}/cover?v=${editingContest.coverVersion}`
                  : null
              }
              onRemove={() =>
                void perform(async () => {
                  if (!editingContest.id) return;
                  await call(`${base}/${editingContest.id}/cover`, {
                    method: 'DELETE',
                  });
                  setEditingContest({ ...editingContest, coverVersion: null });
                }, 'Immagine rimossa.')
              }
            />
            <button disabled={busy}>Salva concorso</button>
            {editingContest.id && (
              <button type="button" onClick={resetContest}>
                Annulla modifica concorso
              </button>
            )}
          </form>
        </FormFeedback>
      </section>
      {editingEdition && (
        <section className="edition-editor" id="edition-editor" tabIndex={-1}>
          <h2>
            {editingEdition.edition
              ? 'Configurazione edizione'
              : 'Nuova edizione'}
          </h2>
          <EditionForm
            key={`${editingEdition.contestId}-${editingEdition.edition?.id ?? 'new'}-${editingEdition.edition?.version ?? 0}`}
            initial={editingEdition.configuration}
            initialKeys={editingEdition.edition?.revisions[0]?.sectionMandates?.map(
              (m) => m.key,
            )}
            existingDraft={Boolean(editingEdition.edition)}
            readOnly={Boolean(
              editingEdition.edition &&
              editingEdition.edition.status !== 'draft',
            )}
            busy={busy}
            onCancel={() => setEditingEdition(null)}
            onSave={async (configuration, sectionKeys) => {
              return perform(async () => {
                const item = editingEdition;
                await call(
                  `${base}/${item.contestId}/editions${item.edition ? `/${item.edition.id}` : ''}`,
                  {
                    method: item.edition ? 'PUT' : 'POST',
                    body: JSON.stringify({
                      configuration,
                      sectionKeys,
                      ...(item.edition
                        ? { version: item.edition.version }
                        : {}),
                    }),
                  },
                );
                setEditingEdition(null);
              }, 'Bozza salvata. È stata conservata una nuova versione.');
            }}
          />
        </section>
      )}
      {history && (
        <section className="panel history-panel">
          <h2>Versioni di {history.name}</h2>
          <p>
            Ogni versione conserva documenti, sezioni e regole del momento del
            salvataggio.
          </p>
          {history.revisions.map((revision) => {
            const configuration = editionSchema.parse(revision.configuration);
            return (
              <details key={revision.version}>
                <summary>
                  Versione {revision.version} —{' '}
                  {new Date(revision.createdAt).toLocaleString('it-IT')}
                </summary>
                <EditionForm
                  initial={configuration}
                  readOnly
                  busy={false}
                  onSave={async () => null}
                  onCancel={() => setHistory(null)}
                />
              </details>
            );
          })}
          <button onClick={() => setHistory(null)}>Chiudi versioni</button>
        </section>
      )}
    </div>
  );
}
