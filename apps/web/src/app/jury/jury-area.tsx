'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  juryAssignmentsSchema,
  juryListingSchema,
  jurySectionPath,
  juryStatusLabels,
  type JuryAssignment,
  type JuryWork,
} from '../../lib/jury-area';
import { PrivateImage } from './private-image';
import { PhotoViewer } from './photo-viewer';

export function JuryArea() {
  const [assignments, setAssignments] = useState<JuryAssignment[]>([]);
  const [selected, setSelected] = useState<JuryAssignment | null>(null);
  const [works, setWorks] = useState<JuryWork[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const generation = useRef(0);
  const discoveryRequest = useRef<AbortController | null>(null);
  const listingRequest = useRef<AbortController | null>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const deny = useCallback((message: string) => {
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

    setBusy(false);
  }, []);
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
      if (!response.ok) throw new Error('Accesso non disponibile');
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

      const items = await refresh();
      if (token !== generation.current) return;
      setAssignments(items);
      setLoaded(true);
    } catch {
      if (token !== generation.current) return;
      deny(
        'Verifica email e autenticatore, poi completa un nuovo accesso con codice autenticatore o di recupero. Se hai già verificato la sessione, riprova.',
      );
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
              i.sectionCode === current.sectionCode &&
              i.status === 'available',
          );
          if (!updated)
            deny('Consultazione terminata o accesso non più autorizzato.');
          else setSelected(updated);
        }
      } catch {
        if (!controller.signal.aborted && token === generation.current)
          deny(
            'Verifica dell’accesso non riuscita. Le fotografie sono state rimosse; riprova.',
          );
      }
    }
    const timer = setInterval(() => void check(), 15000);
    const visibility = () => {
      if (document.hidden)
        deny(
          'Fotografie rimosse mentre la pagina non è attiva. Riapri la sezione per continuare.',
        );
      else void check();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', check);
    const pagehide = () => deny('Riapri la sezione per continuare.');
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
  }, [load, refresh, deny]);
  useEffect(() => {
    if (!selected?.endsAt) return;
    const delay = new Date(selected.endsAt).getTime() - Date.now();
    if (delay > 2147483647) return;
    const timer = setTimeout(
      () =>
        deny(
          'Il periodo di consultazione è terminato. Ricarica per verificare eventuali proroghe.',
        ),
      Math.max(0, delay),
    );
    return () => clearTimeout(timer);
  }, [selected, deny]);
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

    if (!after) {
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
        deny(
          'Accesso non disponibile o revocato. Verifica la sessione e il periodo di consultazione.',
        );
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
          'Caricamento non riuscito. Le fotografie sono state rimosse; riprova.',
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
      <p className="page-description">
        Le edizioni e le sezioni che hai accettato. La consultazione richiede un
        incarico attivo, il rilascio delle opere e il periodo di giudizio
        aperto.
      </p>
      <p>
        <Link href="/account#jury-invitations">
          Inviti da accettare e sicurezza account
        </Link>
      </p>
      {error && (
        <div role="alert">
          <p>{error}</p>
          <Link href="/login?returnTo=%2Fjury">Accedi di nuovo</Link> ·{' '}
          <button onClick={() => void load()}>Riprova</button>
        </div>
      )}
      {!loaded && !error && <p role="status">Caricamento incarichi…</p>}
      {loaded && assignments.length === 0 && !error && (
        <p>
          Nessuna sezione attiva assegnata. Un invito scaduto o revocato non
          concede accesso.
        </p>
      )}
      <div className="jury-assignments">
        {assignments.map((item) => (
          <article key={`${item.editionId}/${item.sectionCode}`}>
            <h2>{item.editionName}</h2>
            <h3>{item.sectionName}</h3>
            <p>{juryStatusLabels[item.status]}</p>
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
            Opere anonime · Nessuna votazione in questa fase. Le fotografie sono
            mostrate interamente, senza ritaglio.
          </p>
          {photos.length === 0 && <p>Nessuna opera in questa sezione.</p>}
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
                <span>Opera {photo.code}</span>
                <span>Fotografia {photo.position}</span>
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
            />
          )}
        </section>
      )}
    </>
  );
}
