'use client';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import Link from 'next/link';
import { juryInvitationLabel } from '../../lib/jury-area';
const inbox = z.array(
  z.object({
    id: z.string(),
    version: z.number(),
    organizationName: z.string(),
    editionName: z.string(),
    sections: z.array(z.string()),
    status: z.string(),
    expiresAt: z.string(),
  }),
);
export function JuryInvitations({
  verified,
  mfa,
}: {
  verified: boolean;
  mfa: boolean;
}) {
  const [items, setItems] = useState<z.infer<typeof inbox>>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    const response = await fetch('/api/jury/invitations');
    if (!response.ok)
      throw new Error('Impossibile caricare gli inviti giuria.');
    setItems(inbox.parse(await response.json()));
  }
  useEffect(() => {
    if (verified)
      void load().catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Servizio non disponibile.'),
      );
  }, [verified]);
  async function accept(id: string, version: number) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/jury/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invitationId: id, version }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.message ?? 'Accettazione non riuscita.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Servizio non disponibile.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="jury-invitations" aria-label="Inviti giuria">
      <h2>Inviti giuria</h2>
      {!verified ? (
        <p>Verifica la tua email per consultare gli inviti.</p>
      ) : (
        <>
          <p>
            Ogni invito vale soltanto per l’edizione e le sezioni indicate.
            L’accettazione non apre ancora la consultazione delle opere.
          </p>
          {!mfa && (
            <p>
              Attiva l’autenticatore nelle impostazioni di sicurezza prima di
              accettare. <Link href="/account">Sicurezza account</Link>
            </p>
          )}
          {items.length === 0 && <p>Nessun invito giuria.</p>}
          {items.map((i) => (
            <article key={i.id}>
              <h3>{i.editionName}</h3>
              <p>
                {i.organizationName} · Sezioni: {i.sections.join(', ')}
              </p>
              <p>
                <strong>Stato: {juryInvitationLabel(i.status)}</strong>
              </p>
              <p>
                Scadenza invito:{' '}
                {new Date(i.expiresAt).toLocaleString('it-IT', {
                  timeZone: 'Europe/Rome',
                })}{' '}
                (Europe/Rome)
              </p>
              {i.status === 'pending' && (
                <button
                  disabled={!mfa || busy}
                  onClick={() => void accept(i.id, i.version)}
                >
                  Accetta invito per {i.editionName}
                </button>
              )}
            </article>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
