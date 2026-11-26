'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import {
  admissionFeedSchema,
  admissionLabels,
  admissionStateLabel,
} from '../../lib/admissions';
import { useVisibleRefresh } from '../../lib/use-visible-refresh';
import { NoticeThumbnail } from '../components/notice-thumbnail';
import {
  locateCurrentNotice,
  type NoticeSelection,
} from '../../lib/notification-navigation';
export function AdmissionNotices({
  registrationId,
}: {
  registrationId?: string;
}) {
  const [data, setData] = useState<z.infer<typeof admissionFeedSchema> | null>(
    null,
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const revision = useRef<string | null>(null);
  const [pageNotice, setPageNotice] = useState('');
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const selection = useRef<NoticeSelection | null>(null);
  const readSequence = useRef(0),
    pending = useRef(false),
    active = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    const sequence = ++readSequence.current;
    active.current?.abort();
    const abort = new AbortController();
    active.current = abort;
    try {
      const fetchPage = async (
        targetPage: number,
        expectedRevision?: string,
      ) => {
        const response = await fetch(
          `/api/account/notifications?page=${targetPage}${registrationId ? `&registrationId=${encodeURIComponent(registrationId)}` : ''}${expectedRevision ? `&revision=${expectedRevision}` : ''}`,
          { cache: 'no-store', signal: abort.signal },
        );
        if (!response.ok) {
          if (
            (response.status === 401 || response.status === 403) &&
            sequence === readSequence.current
          )
            setData(null);
          throw new Error(
            'Notifiche non disponibili. Verifica il tuo accesso.',
          );
        }
        return admissionFeedSchema.parse(await response.json());
      };
      const target = selection.current;
      const located = target
        ? await locateCurrentNotice(target, fetchPage)
        : null;
      const result =
        located?.feed ?? (await fetchPage(page, revision.current ?? undefined));
      if (sequence === readSequence.current && !abort.signal.aborted) {
        if (located) {
          selection.current = null;
          setHighlighted(located.selectedId);
          setPageNotice(
            !located.selectedId
              ? 'La notifica richiesta non è disponibile nel tuo elenco corrente.'
              : located.replaced
                ? 'Quella decisione è stata sostituita: è evidenziato l’esito corrente dell’opera.'
                : 'Notifica selezionata. Puoi segnarla come letta con il pulsante dedicato.',
          );
        }
        revision.current = result.revision;
        if (result.page !== page) {
          setPage(result.page);
          if (!located)
            setPageNotice(
              'Nuovi aggiornamenti: elenco riportato alle notifiche più recenti.',
            );
        }
        setData(result);
        setError('');
      }
    } catch (e) {
      if (sequence === readSequence.current && !abort.signal.aborted) throw e;
    }
  }, [registrationId, page]);
  const refresh = useCallback(() => {
    if (!pending.current)
      void load().catch((e) =>
        setError(e instanceof Error ? e.message : 'Notifiche non disponibili.'),
      );
  }, [load]);
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => {
    refresh();
    return () => {
      readSequence.current++;
      active.current?.abort();
    };
  }, [refresh]);
  useEffect(() => {
    if (registrationId) return;
    const selectFromHash = () => {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const parsed = z
        .object({ id: z.uuid(), entryId: z.uuid() })
        .safeParse({ id: hash.get('notice'), entryId: hash.get('entry') });
      if (!parsed.success) {
        selection.current = null;
        setHighlighted(null);
        return;
      }
      selection.current = parsed.data;
      refreshRef.current();
    };
    selectFromHash();
    window.addEventListener('hashchange', selectFromHash);
    return () => window.removeEventListener('hashchange', selectFromHash);
  }, [registrationId]);
  useEffect(() => {
    if (!highlighted || !data?.items.some((n) => n.id === highlighted)) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(`notice-${highlighted}`);
      element?.scrollIntoView({ block: 'center' });
      element?.focus({ preventScroll: true });
    });
    const timer = window.setTimeout(() => setHighlighted(null), 6000);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [highlighted, data]);
  useVisibleRefresh(refresh, 'lumio:entries-changed');
  useEffect(() => {
    window.addEventListener('lumio:notifications-changed', refresh);
    return () =>
      window.removeEventListener('lumio:notifications-changed', refresh);
  }, [refresh]);
  async function update(body: unknown) {
    if (pending.current) return;
    pending.current = true;
    readSequence.current++;
    active.current?.abort();
    const previous = data;
    let confirmed = false;
    if (
      body &&
      typeof body === 'object' &&
      'enabled' in body &&
      typeof body.enabled === 'boolean' &&
      data
    )
      setData({ ...data, enabled: body.enabled });
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/account/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error('Modifica non salvata. Riprova.');
      confirmed = true;
      await load();
    } catch (e) {
      if (!confirmed) setData(previous);
      setError(
        confirmed
          ? 'Modifica salvata. Impossibile aggiornare il riepilogo: ricarica la pagina.'
          : e instanceof Error
            ? e.message
            : 'Connessione non disponibile.',
      );
    } finally {
      if (confirmed)
        window.dispatchEvent(new Event('lumio:notifications-changed'));
      pending.current = false;
      setBusy(false);
    }
  }
  const notices = data?.page === page ? data.items : null;
  return (
    <section
      id={registrationId ? undefined : 'notifications'}
      className="panel"
      aria-label="Esiti delle opere"
    >
      <h2>Esiti delle opere</h2>
      <p>
        La verifica tecnica e la decisione amministrativa sono distinte. Le
        modifiche alle opere sono consentite soltanto entro le scadenze
        dell’iscrizione.
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {busy && <p role="status">Salvataggio in corso…</p>}
      {pageNotice && <p role="status">{pageNotice}</p>}
      {data && (
        <label>
          <input
            type="checkbox"
            checked={data.enabled}
            disabled={busy}
            onChange={(e) => void update({ enabled: e.target.checked })}
          />
          Ricevi email riepilogative degli esiti (raggruppate ogni 5 minuti)
        </label>
      )}
      <h3>Notifiche degli esiti</h3>
      <p>
        Una voce per opera, dalla decisione più recente alla più vecchia. Lo
        storico delle decisioni rimane conservato.
      </p>
      {data && (
        <p>
          {data.total}{' '}
          {data.total === 1 ? 'opera con esito' : 'opere con esito'}.
        </p>
      )}
      {notices?.length === 0 && (
        <p>Nessuna decisione amministrativa ricevuta.</p>
      )}
      {notices?.map((n) => (
        <article
          id={`notice-${n.id}`}
          tabIndex={-1}
          className={`admission-notice notice-card${highlighted === n.id ? ' notice-selected' : ''}`}
          key={n.id}
        >
          <NoticeThumbnail
            key={`${n.id}:${n.thumbnailAvailable}`}
            id={n.id}
            available={n.thumbnailAvailable}
          />
          <div>
            <h4>
              {n.title} —{' '}
              {!n.available
                ? 'Opera non più disponibile'
                : admissionStateLabel({
                    state: n.currentState,
                    needsReview: n.needsReview,
                  })}
            </h4>
            <p>
              {n.contestName} · {n.editionName}
            </p>
            <p>
              Ultima decisione:{' '}
              <time dateTime={n.createdAt}>
                {new Date(n.createdAt).toLocaleString('it-IT')}
              </time>{' '}
              · {n.readAt ? 'Letta' : 'Non letta'}
            </p>
            {n.needsReview && (
              <p>
                I contenuti sono cambiati: la precedente decisione «
                {admissionLabels[n.state]}» non è più valida. Non è stata
                registrata una nuova decisione amministrativa.
              </p>
            )}
            {n.reason && (
              <p>
                {n.needsReview
                  ? 'Motivazione della decisione precedente'
                  : 'Motivazione'}
                : {n.reason}
              </p>
            )}
            <div className="actions">
              <a
                className="notice-card-link"
                href={`/registrations/${n.registrationId}#entry-${encodeURIComponent(n.entryId)}`}
              >
                Apri la tua iscrizione
              </a>
              {!n.readAt && (
                <button
                  className="notice-card-action"
                  disabled={busy}
                  onClick={() => void update({ readId: n.id })}
                >
                  Segna come letta
                </button>
              )}
            </div>
          </div>
        </article>
      ))}
      {!notices && <p role="status">Caricamento notifiche…</p>}
      <nav className="actions" aria-label="Pagine notifiche">
        <button
          aria-label="Notifiche precedenti"
          disabled={busy || page === 0}
          onClick={() => setPage((p) => p - 1)}
        >
          Più recenti
        </button>
        <span>Pagina {page + 1}</span>
        <button
          aria-label="Notifiche successive"
          disabled={busy || !data || (page + 1) * 20 >= data.total}
          onClick={() => setPage((p) => p + 1)}
        >
          Più vecchie
        </button>
      </nav>
    </section>
  );
}
