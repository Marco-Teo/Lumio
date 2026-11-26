'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { z } from 'zod';
import { admissionFeedSchema, admissionLabels } from '../../lib/admissions';
const responseSchema = admissionFeedSchema;
export function AdmissionNotices({
  registrationId,
}: {
  registrationId?: string;
}) {
  const [data, setData] = useState<z.infer<typeof responseSchema> | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const readSequence = useRef(0);
  const pending = useRef(false);
  const load = useCallback(async () => {
    const sequence = ++readSequence.current;
    try {
      const response = await fetch(
        '/api/account/notifications?page=' +
          page +
          (registrationId
            ? `&registrationId=${encodeURIComponent(registrationId)}`
            : ''),
        {
          cache: 'no-store',
        },
      );
      if (!response.ok) throw new Error('Notifiche non disponibili.');
      const result = responseSchema.parse(await response.json());
      if (sequence === readSequence.current) setData(result);
    } catch (error) {
      if (sequence === readSequence.current) throw error;
    }
  }, [registrationId, page]);
  useEffect(() => {
    void load().catch((e) =>
      setError(e instanceof Error ? e.message : 'Notifiche non disponibili.'),
    );
    return () => {
      readSequence.current++;
    };
  }, [load]);
  async function update(body: unknown) {
    if (pending.current) return;
    pending.current = true;
    readSequence.current++;
    let confirmed = false;
    const previous = data;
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
      pending.current = false;
      setBusy(false);
    }
  }
  const notices = data?.items.filter(
    (n) => !registrationId || n.registrationId === registrationId,
  );
  return (
    <section className="panel" aria-label="Esiti delle opere">
      <h2>Esiti delle opere</h2>
      <p>
        L’ammissione amministrativa è distinta dalla verifica tecnica e dalla
        selezione per la giuria. Le modifiche sono consentite soltanto entro le
        scadenze dell’iscrizione.
      </p>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Salvataggio in corso…</p>}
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
      {!!data?.states.length && <h3>Stato corrente delle opere</h3>}
      {data?.states.map((work) => (
        <article key={work.entryId}>
          <h4>
            {work.title} —{' '}
            {work.historicalFrozen
              ? 'Nel manifest storico: ammissione retroattiva non richiesta'
              : admissionLabels[work.state]}
          </h4>
          {work.needsReview && (
            <p>I contenuti sono cambiati: occorre un nuovo esame.</p>
          )}
          {work.reason && <p>Motivazione: {work.reason}</p>}
        </article>
      ))}
      <h3>Notifiche degli esiti</h3>
      {notices?.length === 0 && (
        <p>Nessuna decisione amministrativa ricevuta.</p>
      )}
      {notices?.map((n) => (
        <article key={n.id}>
          <h4>
            {n.title} — {admissionLabels[n.state]}
          </h4>
          <p>
            {n.contestName} · {n.editionName} ·{' '}
            {new Date(n.createdAt).toLocaleString('it-IT')} ·{' '}
            {n.readAt ? 'Letta' : 'Non letta'}
          </p>
          {n.superseded && (
            <p>
              <strong>
                Esito superato: consulta gli aggiornamenti o lo stato corrente
                dell’opera.
              </strong>
            </p>
          )}
          {n.reason && <p>Motivazione: {n.reason}</p>}
          <div className="actions">
            <Link href={`/registrations/${n.registrationId}`}>
              Apri la tua iscrizione
            </Link>
            {!n.readAt && (
              <button
                disabled={busy}
                onClick={() => void update({ readId: n.id })}
              >
                Segna come letta
              </button>
            )}
          </div>
        </article>
      ))}
      <nav className="actions" aria-label="Pagine notifiche">
        <button
          disabled={busy || page === 0}
          onClick={() => setPage((p) => p - 1)}
        >
          Notifiche precedenti
        </button>
        <span>Pagina {page + 1}</span>
        <button
          disabled={busy || !data || data.items.length < 20}
          onClick={() => setPage((p) => p + 1)}
        >
          Notifiche successive
        </button>
      </nav>
    </section>
  );
}
