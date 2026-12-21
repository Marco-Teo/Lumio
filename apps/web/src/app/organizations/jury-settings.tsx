'use client';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { juryInvitationLabel } from '../../lib/jury-area';
import { VotingSettings } from './voting-settings';
import {
  calendarInstant,
  zonedCalendarInput,
  juryCalendarInput,
} from '../../lib/jury-calendar';

type Calendar = {
  version: number;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  finalized: boolean;
  concluded: boolean;
};
export type Overview = {
  preparation: {
    frozen: boolean;
    required: number;
    ready: number;
    processing: number;
    failed: number;
    pending: number;
    complete: boolean;
    released: boolean;
  };
  calendar: Calendar | null;
  invitations: {
    id: string;
    version: number;
    sections: string[];
    status: string;
    recipientEmail: string;
    expiresAt: string;
  }[];
  assignments: {
    id: string;
    version: number;
    sectionCode: string;
    revoked: boolean;
    invitationId: string | null;
  }[];
};
async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error(
      'Risposta del server non disponibile. L’operazione non è confermata: riprova.',
    );
  }
  if (!response.ok)
    throw new Error(
      result &&
        typeof result === 'object' &&
        'message' in result &&
        typeof result.message === 'string'
        ? result.message
        : 'Operazione non riuscita.',
    );
  return result as T;
}
export function JurySettings({
  organizationId,
  editionId,
  editionVersion,
  status,
  sections,
  refreshToken = 0,
  onUpdated,
}: {
  organizationId: string;
  editionId: string;
  editionVersion: number;
  status: string;
  sections: { code: string; name: string }[];
  refreshToken?: number;
  onUpdated?: () => void;
}) {
  const base = `/api/v1/organizations/${organizationId}/jury/${editionId}`;
  const uid = useId();
  const [data, setData] = useState<Overview | null>(null);
  const [saved, setSaved] = useState<Calendar | null>(null);
  const [start, setStart] = useState(''),
    [end, setEnd] = useState(''),
    [zone, setZone] = useState('Europe/Rome');
  const [email, setEmail] = useState(''),
    [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [calendarMessage, setCalendarMessage] = useState('');
  const [calendarError, setCalendarError] = useState('');
  const pending = useRef(false);
  function clearCalendarFeedback() {
    setCalendarMessage('');
    setCalendarError('');
  }
  const load = useCallback(
    async (reset = false) => {
      const result = await request<Overview>(base);
      setData(result);
      if (reset) {
        setSaved(result.calendar);
        setZone(result.calendar?.timeZone ?? 'Europe/Rome');
        setStart(
          result.calendar
            ? zonedCalendarInput(
                result.calendar.startsAt,
                result.calendar.timeZone,
              )
            : '',
        );
        setEnd(
          result.calendar
            ? zonedCalendarInput(
                result.calendar.endsAt,
                result.calendar.timeZone,
              )
            : '',
        );
      }
    },
    [base],
  );
  useEffect(() => {
    void load(true).catch(() =>
      setError('Impossibile caricare la preparazione della giuria.'),
    );
  }, [load]);
  useEffect(() => {
    if (refreshToken)
      void load(false).catch(() =>
        setError(
          'Impossibile aggiornare lo stato della preparazione. I valori inseriti sono conservati.',
        ),
      );
  }, [load, refreshToken]);
  const dirty =
    data &&
    (zone !== (saved?.timeZone ?? 'Europe/Rome') ||
      start !==
        (saved ? zonedCalendarInput(saved.startsAt, saved.timeZone) : '') ||
      end !== (saved ? zonedCalendarInput(saved.endsAt, saved.timeZone) : ''));
  const disabled =
    busy ||
    !data ||
    status === 'archived' ||
    !!saved?.finalized ||
    !!saved?.concluded;
  async function perform(operation: string, input: unknown, reset = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    if (operation === 'calendar') clearCalendarFeedback();
    try {
      const result = await request<{ version?: number }>(base, {
        operation,
        data: input,
      });
      if (operation === 'calendar') {
        if (
          !Number.isInteger(result.version) ||
          !result.version ||
          result.version < 1
        )
          throw new Error(
            'Il server non ha confermato il salvataggio del calendario. Aggiorna i dati prima di riprovare.',
          );
        const confirmed = juryCalendarInput.parse(input);
        setSaved({
          version: result.version,
          startsAt: confirmed.startsAt,
          endsAt: confirmed.endsAt,
          timeZone: confirmed.timeZone,
          concluded: false,
          finalized: false,
        });
      }
      if (operation === 'calendar')
        setCalendarMessage('Calendario salvato correttamente.');
      else setMessage('Operazione confermata dal server.');
      try {
        await load(reset);
      } catch {
        const text =
          'Operazione salvata. Ricarica la pagina per aggiornare i dati.';
        if (operation === 'calendar')
          setCalendarMessage(
            'Calendario salvato. Ricarica la pagina per aggiornare il riepilogo.',
          );
        else setMessage(text);
      }
      onUpdated?.();
    } catch (cause) {
      const text =
        cause instanceof TypeError
          ? 'Connessione non disponibile. Il salvataggio non è confermato: i valori inseriti sono conservati, riprova.'
          : cause instanceof Error
            ? cause.message
            : 'Servizio non disponibile. La scelta locale è conservata.';
      if (operation === 'calendar') setCalendarError(text);
      else setError(text);
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }
  async function save(operation: 'save' | 'reopen') {
    try {
      const startsAt =
          saved &&
          zone === saved.timeZone &&
          start === zonedCalendarInput(saved.startsAt, zone)
            ? saved.startsAt
            : calendarInstant(start, zone),
        endsAt =
          saved &&
          zone === saved.timeZone &&
          end === zonedCalendarInput(saved.endsAt, zone)
            ? saved.endsAt
            : calendarInstant(end, zone);
      if (
        operation === 'reopen' &&
        !window.confirm(
          'Riaprire esplicitamente le votazioni di questa edizione? L’operazione sarà registrata e non ripristinerà incarichi revocati.',
        )
      )
        return;
      await perform(
        'calendar',
        {
          editionVersion,
          version: saved?.version ?? 0,
          startsAt,
          endsAt,
          timeZone: zone,
          operation,
        },
        true,
      );
    } catch (cause) {
      setCalendarMessage('');
      setCalendarError(
        cause instanceof Error ? cause.message : 'Controlla le date.',
      );
    }
  }
  function invite(event: FormEvent) {
    event.preventDefault();
    void perform('invite', { editionVersion, email, sections: codes });
  }
  return (
    <section className="jury-settings" aria-label="Calendario e inviti giuria">
      <h3>Calendario e inviti giuria</h3>
      <p>
        Calendario operativo separato dalla configurazione pubblicata. Gli
        inviti si amministrano qui, per questa edizione e le sue sezioni. I
        giurati consultano le opere nell’Area giuria dopo il rilascio e durante
        la finestra prevista. Conferma e attivazione del voto sono operazioni
        distinte.
      </p>
      {data?.preparation && (
        <section aria-label="Preparazione privata delle copie giuria">
          <h4>Copie private per la giuria</h4>
          <p>
            La preparazione usa soltanto le revisioni congelate. Non rilascia le
            opere e non concede accesso alla giuria.
          </p>
          <p aria-live="polite">
            Richieste: {data.preparation.required}; pronte:{' '}
            {data.preparation.ready}; in elaborazione:{' '}
            {data.preparation.processing}; in attesa: {data.preparation.pending}
            ; fallite: {data.preparation.failed}.
          </p>
          {data.preparation.complete && (
            <p>
              {data.preparation.released
                ? 'Rilascio confermato. La consultazione richiede comunque incarico valido, MFA e finestra attiva.'
                : 'Preparazione completata. Le copie restano private fino al rilascio esplicito.'}
            </p>
          )}
          {data.preparation.complete && !data.preparation.released && (
            <button
              className="final-action"
              type="button"
              disabled={
                busy ||
                status !== 'published' ||
                !data.calendar ||
                data.calendar.concluded ||
                data.calendar.finalized
              }
              onClick={() => {
                if (
                  window.confirm(
                    'Rilasciare esplicitamente le copie private del manifest? La consultazione resterà limitata ai giurati autorizzati nella finestra configurata. Non saranno pubblicati risultati.',
                  )
                )
                  void perform('releaseImages', { editionVersion });
              }}
            >
              Rilascia immagini alla giuria
            </button>
          )}
          {!data.preparation.frozen && (
            <p>Occorre prima un manifest congelato delle opere selezionate.</p>
          )}
          <button
            type="button"
            disabled={
              busy || status !== 'published' || !data.preparation.frozen
            }
            onClick={() => {
              if (
                window.confirm(
                  'Preparare le copie private delle revisioni congelate? Le immagini possono occupare molto spazio. Nessuna opera sarà rilasciata alla giuria.',
                )
              )
                void perform('prepareImages', { editionVersion });
            }}
          >
            Prepara copie private
          </button>
          {data.preparation.failed > 0 && (
            <>
              <p>
                Alcune copie non sono state preparate. Verifica con il gestore
                del sistema disponibilità degli originali, spazio e memoria
                prima di riprovare.
              </p>
              <button
                type="button"
                disabled={busy || status !== 'published'}
                onClick={() => {
                  if (
                    window.confirm(
                      'Riprovare le copie fallite senza modificare quelle già pronte?',
                    )
                  )
                    void perform('prepareImages', {
                      editionVersion,
                      retryFailed: true,
                    });
                }}
              >
                Riprova copie fallite
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void load()
                .then(() => onUpdated?.())
                .catch(() =>
                  setError('Impossibile aggiornare lo stato delle copie.'),
                )
            }
          >
            Aggiorna stato copie
          </button>
        </section>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save('save');
        }}
      >
        <fieldset
          disabled={disabled}
          aria-describedby={`${uid}-notice ${uid}-dates`}
        >
          <legend>Date delle votazioni</legend>
          <p className="field-hint">
            Queste date delimitano la consultazione delle opere rilasciate alla
            giuria. Per registrare i voti servono anche regole confermate e
            attivazione esplicita, oltre ai requisiti di accesso del giurato.
          </p>
          <label>
            Fuso orario IANA
            <input
              value={zone}
              onChange={(event) => {
                clearCalendarFeedback();
                setZone(event.target.value);
              }}
              required
              placeholder="Europe/Rome"
            />
          </label>
          <p>
            Fuso orario delle votazioni:{' '}
            <strong>{zone || 'da indicare'}</strong>
          </p>
          <label>
            Inizio votazioni
            <input
              type="datetime-local"
              value={start}
              onChange={(event) => {
                clearCalendarFeedback();
                setStart(event.target.value);
              }}
              required
            />
          </label>
          <label>
            Fine votazioni
            <input
              type="datetime-local"
              value={end}
              onChange={(event) => {
                clearCalendarFeedback();
                setEnd(event.target.value);
              }}
              required
            />
          </label>
          <p id={`${uid}-dates`}>
            Inizio e fine votazioni sono obbligatori prima di aprire la fase di
            giudizio. Inizio incluso, fine esclusa.
          </p>
          {dirty && <p role="status">Modifiche non salvate al calendario.</p>}
          {saved && (
            <p>
              Salvato:{' '}
              {zonedCalendarInput(saved.startsAt, saved.timeZone).replace(
                'T',
                ' ',
              )}{' '}
              →{' '}
              {zonedCalendarInput(saved.endsAt, saved.timeZone).replace(
                'T',
                ' ',
              )}{' '}
              ({saved.timeZone}), versione {saved.version}.
            </p>
          )}
          {dirty && saved && (
            <p>
              Nuova fine proposta: {end.replace('T', ' ') || 'da indicare'} (
              {zone}). Anticiparla riduce il periodo di accesso e voto;
              posticiparla estende quello dei soli giurati ancora autorizzati.
              Se le votazioni sono già chiuse, serve una riapertura esplicita.
            </p>
          )}
          <button disabled={disabled}>Salva calendario</button>
          {saved && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void save('reopen')}
            >
              Riapri esplicitamente le votazioni
            </button>
          )}
        </fieldset>
        {calendarError && (
          <p className="publication-feedback" role="alert">
            {calendarError}
          </p>
        )}
        {calendarMessage && (
          <p className="publication-feedback" role="status">
            {calendarMessage}
          </p>
        )}
      </form>
      <aside id={`${uid}-notice`} className="publication-feedback">
        <h4>Cosa succede alla fine delle votazioni?</h4>
        <p>
          La data di fine votazioni determina la chiusura automatica della fase
          di giudizio di questa edizione.
        </p>
        <p>
          Dopo questa scadenza, i giurati non potranno più accedere alle opere
          riservate alla giuria, inserire nuovi voti o modificare quelli già
          espressi.
        </p>
        <p>
          Se necessario, potrai prorogare il periodo di votazione. Ogni modifica
          sarà registrata.
        </p>
        <p>
          La chiusura delle votazioni non pubblica automaticamente i risultati:
          sarai tu a decidere quando renderli pubblici.
        </p>
      </aside>
      <p>
        La fine delle votazioni non conclude automaticamente l’edizione e non
        archivia il concorso. La pubblicazione dei risultati è un’operazione
        distinta e futura.
      </p>
      {saved?.finalized && (
        <p>Risultati finalizzati: nessuna riapertura ordinaria.</p>
      )}
      {status === 'published' ? (
        <form onSubmit={invite}>
          <h4>Invita un giurato</h4>
          <p>
            L’invito compare nell’account Lumio del destinatario e scade dopo 72
            ore. Non viene inviata un’email. Le sezioni saranno accettate
            insieme, senza privilegi sull’organizzazione.
          </p>
          <label>
            Email dell’account Lumio
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
          </label>
          <fieldset disabled={busy}>
            <legend>Sezioni da invitare</legend>
            {sections.map((s) => (
              <label key={s.code}>
                <input
                  type="checkbox"
                  checked={codes.includes(s.code)}
                  onChange={(e) =>
                    setCodes(
                      e.target.checked
                        ? [...codes, s.code]
                        : codes.filter((c) => c !== s.code),
                    )
                  }
                />
                {s.name} ({s.code})
              </label>
            ))}
          </fieldset>
          <button disabled={busy || !data || codes.length === 0}>
            Crea invito giuria
          </button>
        </form>
      ) : (
        <p>
          {status === 'archived'
            ? 'Edizione archiviata: non puoi creare nuovi inviti, ma puoi revocare gli incarichi esistenti.'
            : 'Gli inviti sono disponibili dopo la pubblicazione dell’edizione.'}
        </p>
      )}
      {!!data?.invitations.length && (
        <h4>Inviti inviati per questa edizione</h4>
      )}
      <div className="jury-invitation-list">
        {data?.invitations.map((i) => (
          <article
            key={i.id}
            className="jury-invitation"
            aria-label={`Invito a ${i.recipientEmail}`}
          >
            <div>
              <strong>{i.recipientEmail}</strong>
              <p>
                Sezioni:{' '}
                {i.sections
                  .map(
                    (code) =>
                      sections.find((s) => s.code === code)?.name ?? code,
                  )
                  .join(', ')}
              </p>
              <p>
                Stato:{' '}
                <span className="badge badge-neutral">
                  {juryInvitationLabel(i.status)}
                </span>
              </p>
            </div>
            <div className="actions">
              {i.status !== 'revoked' && (
                <button
                  className="danger"
                  aria-label={`Revoca invito ${i.recipientEmail}`}
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Revocare l’invito e tutti gli incarichi collegati?',
                      )
                    )
                      void perform('revokeInvitation', {
                        editionVersion,
                        invitationId: i.id,
                        version: i.version,
                      });
                  }}
                >
                  Revoca invito
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {data?.assignments
        .filter((a) => !a.revoked)
        .map((a) => (
          <div key={a.id} className="jury-assignment-row">
            <p>
              Incarico {a.sectionCode}
              {!a.invitationId && ' — nessuna accettazione, non operativo'}
            </p>
            <button
              className="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Revocare questo incarico?'))
                  void perform('revokeAssignment', {
                    editionVersion,
                    assignmentId: a.id,
                    version: a.version,
                  });
              }}
            >
              Revoca incarico {a.sectionCode}
            </button>
          </div>
        ))}
      {data && <VotingSettings key={base} base={base} refreshToken={data} />}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
