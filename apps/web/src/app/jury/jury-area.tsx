'use client';
import { AnonymousCode } from './anonymous-code';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  juryAssignmentsSchema,
  juryListingSchema,
  jurySectionPath,
  juryStatusLabels,
  juryStatusDescriptions,
  juryAccessMessage,
  type JuryAssignment,
  type JuryWork,
} from '../../lib/jury-area';
import { PrivateImage } from './private-image';
import { PhotoViewer } from './photo-viewer';
import type { CurrentVote } from '../../lib/jury-vote-client';

class JuryRequestError extends Error {
  constructor(readonly status: number) {
    super('Accesso non disponibile');
  }
}
function accessMessage(cause: unknown) {
  return juryAccessMessage(
    cause instanceof JuryRequestError ? cause.status : undefined,
  );
}

export function JuryArea() {
  const [assignments, setAssignments] = useState<JuryAssignment[]>([]);
  const [selected, setSelected] = useState<JuryAssignment | null>(null);
  const [works, setWorks] = useState<JuryWork[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [observedVotes, setObservedVotes] = useState<
    Record<string, CurrentVote['state']>
  >({});
  const voteRisk = useRef(false);
  const riskChanged = useCallback((risk: boolean) => {
    voteRisk.current = risk;
  }, []);
  const observed = useCallback((value: CurrentVote) => {
    setObservedVotes((old) => ({ ...old, [value.code]: value.state }));
  }, []);
  const generation = useRef(0);
  const discoveryRequest = useRef<AbortController | null>(null);
  const listingRequest = useRef<AbortController | null>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const deny = useCallback((message: string) => {
    if (voteRisk.current)
      message +=
        ' Una modifica non confermata è stata rimossa dalla vista: non considerarla salvata.';
    setObservedVotes({});
    generation.current++;
    discoveryRequest.current?.abort();
    listingRequest.current?.abort();
    discoveryRequest.current = null;
    listingRequest.current = null;
    selectedRef.current = null;
    setSelected(null);
    setWorks([]);
    setView(null);
    setAssignments([]);
    setError(message);
    setNotice('');
    setBusy(false);
  }, []);
  const pause = useCallback(
    (
      message = 'Consultazione in pausa: le fotografie sono state rimosse dalla vista. Riapri la sezione per continuare.',
    ) => {
      const hadPhotos = !!selectedRef.current || !!listingRequest.current;
      generation.current++;
      discoveryRequest.current?.abort();
      listingRequest.current?.abort();
      discoveryRequest.current = null;
      listingRequest.current = null;
      selectedRef.current = null;
      setSelected(null);
      setWorks([]);
      setView(null);
      setBusy(false);
      if (hadPhotos) setNotice(message);
      if (voteRisk.current)
        setNotice(
          `${message} Una modifica non confermata è stata rimossa dalla vista: non considerarla salvata.`,
        );
      setObservedVotes({});
    },
    [],
  );
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const controller = new AbortController();
    discoveryRequest.current = controller;
    try {
      const response = await fetch('/api/jury/assignments', {
        cache: 'no-store',
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10000),
          ...(signal ? [signal] : []),
        ]),
      });
      if (!response.ok) throw new JuryRequestError(response.status);
      return juryAssignmentsSchema.parse(await response.json());
    } finally {
      if (discoveryRequest.current === controller)
        discoveryRequest.current = null;
    }
  }, []);
  const load = useCallback(async () => {
    if (discoveryRequest.current) return;
    const token = generation.current;
    try {
      setError('');
      setNotice('');
      const items = await refresh();
      if (token !== generation.current) return;
      setAssignments(items);
      setLoaded(true);
    } catch (cause) {
      if (token !== generation.current) return;
      deny(accessMessage(cause));
    }
  }, [deny, refresh]);
  useEffect(() => {
    void load();
    const controller = new AbortController();
    async function check() {
      if (document.hidden || discoveryRequest.current) return;
      const current = selectedRef.current,
        token = generation.current;
      try {
        const items = await refresh(controller.signal);
        if (controller.signal.aborted || token !== generation.current) return;
        setAssignments(items);
        setLoaded(true);
        if (current) {
          const updated = items.find(
            (i) =>
              i.editionId === current.editionId &&
              i.sectionCode === current.sectionCode,
          );
          if (!updated)
            deny('Consultazione terminata o accesso non più autorizzato.');
          else if (updated.status !== 'available')
            pause(
              `${juryStatusLabels[updated.status]}. ${juryStatusDescriptions[updated.status]}`,
            );
          else setSelected(updated);
        }
      } catch (cause) {
        if (!controller.signal.aborted && token === generation.current)
          deny(accessMessage(cause));
      }
    }
    const timer = setInterval(() => void check(), 15000);
    const visibility = () => {
      if (document.hidden) pause();
      else void check();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', check);
    const pagehide = () => pause();
    window.addEventListener('pagehide', pagehide);
    return () => {
      generation.current++;
      controller.abort();
      discoveryRequest.current?.abort();
      listingRequest.current?.abort();
      discoveryRequest.current = null;
      listingRequest.current = null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', check);
      window.removeEventListener('pagehide', pagehide);
    };
  }, [load, refresh, deny, pause]);
  useEffect(() => {
    if (!selected?.endsAt) return;
    const delay = new Date(selected.endsAt).getTime() - Date.now();
    if (delay > 2147483647) return;
    const timer = setTimeout(
      () => {
        pause(
          'Il periodo di consultazione indicato è terminato. Aggiorna l’elenco per verificare eventuali proroghe.',
        );
        setAssignments((items) =>
          items.filter((item) => item.editionId !== selected.editionId),
        );
      },
      Math.max(0, delay),
    );
    return () => clearTimeout(timer);
  }, [selected, pause]);
  async function openSection(
    item: JuryAssignment,
    after?: string,
    nextOffset = 0,
  ) {
    const token = ++generation.current;
    listingRequest.current?.abort();
    const request = new AbortController();
    listingRequest.current = request;
    setBusy(true);
    setError('');
    setNotice('');
    if (!after) {
      setObservedVotes({});
      selectedRef.current = null;
      setView(null);
      setWorks([]);
      setSelected(null);
    }
    try {
      const response = await fetch(
        `${jurySectionPath(item.editionId, item.sectionCode)}/works${after ? `?after=${encodeURIComponent(after)}` : ''}`,
        {
          cache: 'no-store',
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(30000)]),
        },
      );
      if (token !== generation.current) return;
      if (!response.ok) {
        deny(accessMessage(new JuryRequestError(response.status)));
        return;
      }
      const result = juryListingSchema.parse(await response.json());
      if (token !== generation.current) return;
      selectedRef.current = item;
      setSelected(item);
      setCursor(result.next);
      setWorks((old) => (after ? [...old, ...result.items] : result.items));
      setOffset(nextOffset);
    } catch {
      if (token === generation.current)
        deny(
          'Impossibile caricare la sezione. Controlla la connessione e riprova.',
        );
    } finally {
      if (listingRequest.current === request) listingRequest.current = null;
      if (token === generation.current) setBusy(false);
    }
  }
  const photos = works.flatMap((w) =>
    w.photos.map((p) => ({ ...p, code: w.code })),
  );
  function closeViewer() {
    setView(null);
    requestAnimationFrame(() => returnFocus.current?.focus());
  }
  return (
    <>
      <Link href="/account" className="home-link">
        Il tuo account
      </Link>
      <h1>Area giuria</h1>
      <div className="jury-intro">
        <div>
          <p className="page-description">
            Le edizioni e le sezioni che hai accettato. La consultazione
            richiede un incarico attivo, il rilascio delle opere e il periodo di
            giudizio aperto.
          </p>
          <p>
            <Link href="/account#jury-invitations">
              Inviti da accettare e sicurezza account
            </Link>
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          Aggiorna elenco
        </button>
      </div>
      {notice && (
        <p className="publication-feedback" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div role="alert">
          <p>{error}</p>
          <Link href="/login?returnTo=%2Fjury">Accedi di nuovo</Link> ·{' '}
          <button onClick={() => void load()}>Riprova</button>
        </div>
      )}
      {!loaded && !error && <p role="status">Caricamento incarichi…</p>}
      {loaded && assignments.length === 0 && !error && (
        <p className="jury-empty">
          Nessuna sezione attiva assegnata. Un invito scaduto o revocato non
          concede accesso.
        </p>
      )}
      <div className="jury-assignments">
        {assignments.map((item) => (
          <article key={`${item.editionId}/${item.sectionCode}`}>
            <div>
              <h2>{item.editionName}</h2>
              <h3>{item.sectionName}</h3>
            </div>
            <div>
              <p>
                <strong>{juryStatusLabels[item.status]}</strong>
              </p>
              <p>{juryStatusDescriptions[item.status]}</p>
              {item.startsAt && item.endsAt && (
                <p>
                  Dal{' '}
                  {new Date(item.startsAt).toLocaleString('it-IT', {
                    timeZone: item.timeZone ?? 'UTC',
                  })}{' '}
                  al{' '}
                  {new Date(item.endsAt).toLocaleString('it-IT', {
                    timeZone: item.timeZone ?? 'UTC',
                  })}{' '}
                  ({item.timeZone})
                </p>
              )}
            </div>
            {item.status === 'available' && (
              <button disabled={busy} onClick={() => void openSection(item)}>
                Apri sezione {item.sectionName}
              </button>
            )}
          </article>
        ))}
      </div>
      {selected && (
        <section aria-label={`Fotografie ${selected.sectionName}`}>
          <h2>{selected.sectionName}</h2>
          <p>
            Opere anonime, mostrate interamente senza ritaglio. La valutazione,
            quando attivata, riguarda l’intera opera, anche per i portfolio.
          </p>
          <p className="jury-vote-grid-note">
            Gli indicatori personali riportano solo l’ultima lettura delle opere
            aperte in questa sessione, non la completezza ufficiale della
            giuria.
          </p>
          {photos.length === 0 && (
            <p className="jury-empty">Nessuna opera in questa sezione.</p>
          )}
          <div className="jury-grid">
            {photos.slice(offset, offset + 6).map((photo, index) => (
              <button
                className="jury-thumbnail"
                key={photo.assetId}
                onClick={(event) => {
                  returnFocus.current = event.currentTarget;
                  setView(offset + index);
                }}
                aria-label={`Apri opera ${photo.code}, fotografia ${photo.position}`}
              >
                {view === null && (
                  <PrivateImage
                    edition={selected.editionId}
                    section={selected.sectionCode}
                    asset={photo.assetId}
                    alt={`Opera ${photo.code}, fotografia ${photo.position}`}
                    denied={deny}
                    thumbnail
                  />
                )}
                <span>Fotografia {photo.position}</span>
                <span>
                  Opera <AnonymousCode code={photo.code} />
                </span>
                {observedVotes[photo.code] && (
                  <span className="jury-vote-indicator">
                    {observedVotes[photo.code] === 'scored'
                      ? 'Valutata'
                      : observedVotes[photo.code] === 'abstained'
                        ? 'Astensione'
                        : 'Non valutata'}
                  </span>
                )}
              </button>
            ))}
          </div>
          {offset > 0 && (
            <button
              disabled={busy}
              onClick={() => setOffset((n) => Math.max(0, n - 6))}
            >
              Fotografie precedenti
            </button>
          )}
          {(offset + 6 < photos.length || cursor) && (
            <button
              disabled={busy}
              onClick={() =>
                cursor && offset + 12 > photos.length
                  ? void openSection(selected, cursor, offset + 6)
                  : setOffset(offset + 6)
              }
            >
              Carica altre fotografie
            </button>
          )}
          {busy && <p role="status">Caricamento…</p>}
          {view !== null && (
            <PhotoViewer
              photos={photos}
              index={view}
              sectionName={selected.sectionName}
              edition={selected.editionId}
              section={selected.sectionCode}
              next={setView}
              more={!!cursor}
              close={closeViewer}
              denied={deny}
              observed={observed}
              riskChanged={riskChanged}
            />
          )}
        </section>
      )}
    </>
  );
}
