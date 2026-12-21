'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchVote,
  votePath,
  sameDecision,
  receiptIsCurrent,
  VoteRequestError,
  type CurrentVote,
  type VoteDecision,
} from '../../lib/jury-vote-client';
import type { JuryVoteInput } from '../../lib/jury-voting';

type Phase =
  | 'loading'
  | 'ready'
  | 'saving'
  | 'conflict'
  | 'uncertain'
  | 'error'
  | 'unavailable';
export function VotePanel({
  edition,
  section,
  code,
  photoCount,
  denied,
  observed,
  guard,
  riskChanged,
}: {
  edition: string;
  section: string;
  code: string;
  photoCount: number;
  denied: (message: string) => void;
  observed: (value: CurrentVote) => void;
  guard: (leave: () => boolean) => void;
  riskChanged: (risk: boolean) => void;
}) {
  const [current, setCurrent] = useState<CurrentVote | null>(null);
  const [draft, setDraft] = useState<VoteDecision | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<JuryVoteInput | null>(null);
  const [confirmWithdrawal, setConfirmWithdrawal] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const callbacks = useRef({ denied, observed });
  callbacks.current = { denied, observed };
  const withdrawButton = useRef<HTMLButtonElement>(null);
  const firstScore = useRef<HTMLButtonElement>(null);
  const cancelWithdrawal = useRef<HTMLButtonElement>(null);
  const path = votePath(edition, section, code);
  const dirty = !!draft && (!current || !sameDecision(draft, current));
  const risk = dirty || !!pending || phase === 'saving';
  const blocked = phase !== 'ready' || confirmWithdrawal;
  function cancelRetraction() {
    setConfirmWithdrawal(false);
    // The trigger becomes focusable again after React commits the update.
    requestAnimationFrame(() => withdrawButton.current?.focus());
  }

  const fail = useCallback((cause: unknown, writing: boolean) => {
    const error =
      cause instanceof VoteRequestError
        ? cause
        : new VoteRequestError('TEMPORARY_ERROR', 503);
    if (
      [
        'SESSION_INVALID',
        'MFA_REQUIRED',
        'ACCESS_UNAVAILABLE',
        'VOTING_CLOSED',
        'VOTING_NOT_OPEN',
      ].includes(error.code)
    ) {
      setPhase('unavailable');
      callbacks.current.denied(
        'Accesso alla valutazione terminato o non più autorizzato.',
      );
    } else if (error.code === 'VOTING_UNAVAILABLE') {
      setCurrent(null);
      setPhase('unavailable');
      setMessage('Puoi continuare a consultare le fotografie.');
    } else if (
      ['VERSION_CONFLICT', 'CONTEXT_STALE', 'COMMAND_CONFLICT'].includes(
        error.code,
      )
    ) {
      setPhase('conflict');
      setMessage(
        'Conflitto: la valutazione o il contesto sono cambiati. La tua modifica non è stata sovrascritta. Ricarica il voto corrente prima di scegliere nuovamente.',
      );
    } else {
      setPhase(writing ? 'uncertain' : 'error');
      setMessage(
        writing
          ? 'Salvataggio non confermato. Verifica lo stato corrente e riprova lo stesso salvataggio: il server potrebbe averlo già registrato.'
          : 'Impossibile recuperare la valutazione. Controlla la connessione e riprova.',
      );
    }
  }, []);
  const read = useCallback(
    async (reset = true) => {
      if (busy.current) return;
      busy.current = true;
      if (reset) setPhase('loading');
      const token = generation.current;
      const controller = new AbortController();
      operation.current = controller;
      try {
        const result = await fetchVote(path, controller.signal);
        if (token !== generation.current || controller.signal.aborted) return;
        if (result.kind !== 'current' || result.evaluation.code !== code)
          throw new Error('Invalid vote');
        setCurrent(result.evaluation);
        callbacks.current.observed(result.evaluation);
        if (reset) {
          setDraft(null);
          setPending(null);
          setPhase('ready');
          setMessage('');
        } else {
          setMessage(
            'Stato corrente verificato. Per confermare il comando rimasto in sospeso, riprova lo stesso salvataggio.',
          );
        }
      } catch (cause) {
        if (token === generation.current && !controller.signal.aborted)
          fail(cause, !reset);
      } finally {
        if (operation.current === controller) {
          operation.current = null;
          busy.current = false;
        }
      }
    },
    [path, code, fail],
  );
  useEffect(() => {
    generation.current++;
    void read();
    return () => {
      generation.current++;
      operation.current?.abort();
      operation.current = null;
      busy.current = false;
    };
  }, [read]);
  useEffect(() => {
    riskChanged(risk);
    guard(
      () =>
        phase !== 'saving' &&
        (!risk ||
          window.confirm(
            'La modifica non è confermata. Uscendo verrà abbandonata in questa pagina. Vuoi uscire?',
          )),
    );
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    if (risk) window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      guard(() => true);
      riskChanged(false);
    };
  }, [risk, phase, guard, riskChanged]);
  useEffect(() => {
    if (confirmWithdrawal) cancelWithdrawal.current?.focus();
  }, [confirmWithdrawal]);

  async function save(decision?: VoteDecision) {
    if (busy.current || !current) return;
    const choice = decision ?? draft;
    if (!pending && !choice) return;
    const command: JuryVoteInput = pending ?? {
      rulesId: current.rulesId,
      grantToken: current.grantToken,
      expectedVersion: current.version,
      commandId: crypto.randomUUID(),
      decision: choice!,
    };
    setPending(command);
    setPhase('saving');
    setMessage('');
    setConfirmWithdrawal(false);
    busy.current = true;
    const token = generation.current;
    const controller = new AbortController();
    operation.current = controller;
    try {
      const response = await fetchVote(path, controller.signal, command);
      if (token !== generation.current || controller.signal.aborted) return;
      if (
        response.kind !== 'receipt' ||
        response.receipt.commandId !== command.commandId ||
        response.receipt.code !== code
      )
        throw new Error('Invalid receipt');
      // Always reconcile the original receipt with a new authorized read.
      const fresh = await fetchVote(path, controller.signal);
      if (token !== generation.current || controller.signal.aborted) return;
      if (fresh.kind !== 'current' || fresh.evaluation.code !== code)
        throw new Error('Invalid current vote');
      setCurrent(fresh.evaluation);
      callbacks.current.observed(fresh.evaluation);
      setPending(null);
      if (receiptIsCurrent(response.receipt, fresh.evaluation)) {
        setDraft(null);
        setPhase('ready');
        setMessage(
          response.receipt.state === 'unrated' ? 'Valutazione ritirata' : '',
        );
        if (command.decision.state === 'unrated')
          requestAnimationFrame(() => firstScore.current?.focus());
      } else {
        setPhase('conflict');
        setMessage(
          'Conflitto: ricevuta confermata, ma il voto corrente è più recente. Nessuna sovrascrittura automatica. Ricarica il voto corrente.',
        );
      }
    } catch (cause) {
      if (token === generation.current && !controller.signal.aborted)
        fail(cause, true);
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        busy.current = false;
      }
    }
  }
  function reload() {
    if (
      risk &&
      !window.confirm(
        'Abbandonare la modifica locale e caricare la valutazione corrente del server?',
      )
    )
      return;
    void read();
  }
  const selected = draft ?? current;
  const status =
    phase === 'loading'
      ? 'Caricamento valutazione…'
      : phase === 'saving'
        ? 'Salvataggio in corso…'
        : phase === 'uncertain'
          ? 'Salvataggio non confermato'
          : phase === 'conflict'
            ? 'Conflitto'
            : phase === 'unavailable'
              ? 'Votazione non disponibile'
              : phase === 'error'
                ? 'Valutazione non verificata'
                : dirty
                  ? 'Modifica non salvata'
                  : current?.state === 'scored'
                    ? `Voto salvato: ${current.score}/5`
                    : current?.state === 'abstained'
                      ? 'Astensione registrata'
                      : 'Non valutata';
  return (
    <section
      className="jury-vote-panel"
      aria-label="Valutazione dell’opera"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && confirmWithdrawal) {
          event.preventDefault();
          event.stopPropagation();
          cancelRetraction();
        }
      }}
    >
      <div className="jury-vote-caption">
        <p role="status" aria-live="polite" aria-atomic="true">
          {status}
        </p>
        {current && phase !== 'unavailable' && (
          <p>
            {photoCount > 1
              ? `Un solo voto per l’intero portfolio (${photoCount} fotografie)`
              : 'Un voto per questa opera'}
          </p>
        )}
      </div>
      {current && phase !== 'unavailable' && (
        <div className="jury-vote-controls">
          <div
            role="group"
            aria-label="Punteggio da 1 a 5"
            className="jury-vote-scores"
          >
            {[1, 2, 3, 4, 5].map((score) => (
              <button
                key={score}
                ref={score === 1 ? firstScore : undefined}
                type="button"
                aria-label={`Punteggio ${score}`}
                aria-pressed={
                  selected?.state === 'scored' && selected.score === score
                }
                disabled={blocked}
                onClick={() => {
                  setDraft({ state: 'scored', score });
                  setMessage('');
                }}
              >
                {score}
              </button>
            ))}
          </div>
          <div className="jury-vote-actions">
            <button
              type="button"
              disabled={blocked}
              aria-pressed={selected?.state === 'abstained'}
              onClick={() => {
                setDraft({ state: 'abstained' });
                setMessage('');
              }}
            >
              Astensione
            </button>
            <button
              type="button"
              aria-label="Salva valutazione"
              disabled={blocked || !dirty}
              onClick={() => void save()}
            >
              Salva
            </button>
            {current.state !== 'unrated' && (
              <button
                type="button"
                ref={withdrawButton}
                disabled={blocked}
                onClick={() => setConfirmWithdrawal(true)}
              >
                Ritira
              </button>
            )}
            {phase === 'ready' && !confirmWithdrawal && (
              <button type="button" aria-label="Ricarica voto" onClick={reload}>
                Rileggi
              </button>
            )}
          </div>
        </div>
      )}
      {confirmWithdrawal && (
        <div
          className="jury-vote-confirm"
          role="group"
          aria-label="Conferma ritiro"
        >
          <p>Ritirare la valutazione? Lo storico rimarrà conservato.</p>
          <button
            type="button"
            ref={cancelWithdrawal}
            onClick={cancelRetraction}
          >
            Annulla
          </button>
          <button type="button" onClick={() => void save({ state: 'unrated' })}>
            Conferma ritiro
          </button>
        </div>
      )}
      {message && (
        <p
          className="jury-vote-message"
          role={
            phase === 'conflict' || phase === 'uncertain' || phase === 'error'
              ? 'alert'
              : undefined
          }
        >
          {message}
        </p>
      )}
      <div className="jury-vote-recovery">
        {(phase === 'conflict' ||
          phase === 'error' ||
          phase === 'unavailable') && (
          <button type="button" onClick={reload}>
            Ricarica voto corrente
          </button>
        )}
        {phase === 'uncertain' && (
          <>
            <button type="button" onClick={() => void read(false)}>
              Verifica esito
            </button>
            {pending && (
              <button type="button" onClick={() => void save()}>
                Riprova lo stesso salvataggio
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
