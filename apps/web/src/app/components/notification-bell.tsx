'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { z } from 'zod';
import { Icon } from './ui-icon';
import { NoticeThumbnail } from './notice-thumbnail';
import { admissionFeedSchema, admissionStateLabel } from '../../lib/admissions';
import { useVisibleRefresh } from '../../lib/use-visible-refresh';

export function NotificationBell() {
  const [data, setData] = useState<z.infer<typeof admissionFeedSchema> | null>(
    null,
  );
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [position, setPosition] = useState({ top: 76, right: 12 });
  const active = useRef<AbortController | null>(null),
    pending = useRef(false);
  const panel = useRef<HTMLElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const reposition = useCallback(() => {
    const bounds = trigger.current?.getBoundingClientRect();
    if (!bounds) return;
    const width = Math.min(420, window.innerWidth - 24);
    setPosition({
      top: Math.min(bounds.bottom + 8, window.innerHeight - 100),
      right: Math.min(
        Math.max(12, window.innerWidth - bounds.right),
        window.innerWidth - width - 12,
      ),
    });
  }, []);
  const load = useCallback(async () => {
    active.current?.abort();
    const abort = new AbortController();
    active.current = abort;
    try {
      const response = await fetch('/api/account/notifications?page=0', {
        cache: 'no-store',
        signal: abort.signal,
      });
      if (!response.ok) {
        if (!abort.signal.aborted) setData(null);
        throw new Error('Notifiche non disponibili. Verifica il tuo accesso.');
      }
      const result = admissionFeedSchema.parse(await response.json());
      if (!abort.signal.aborted) {
        setData(result);
        setError('');
      }
    } catch (e) {
      if (!abort.signal.aborted) throw e;
    }
  }, []);
  const refresh = useCallback(() => {
    if (!pending.current)
      void load().catch(() => setError('Notifiche non disponibili. Riprova.'));
  }, [load]);
  useEffect(() => {
    refresh();
    return () => active.current?.abort();
  }, [refresh]);
  useVisibleRefresh(refresh, 'lumio:notifications-changed');
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', reposition);
    return () => window.removeEventListener('resize', reposition);
  }, [open, reposition]);
  async function markRead(readId: string) {
    if (pending.current) return;
    pending.current = true;
    active.current?.abort();
    setBusy(true);
    setError('');
    let confirmed = false;
    try {
      const response = await fetch('/api/account/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ readId }),
      });
      if (!response.ok) throw new Error('Lettura non salvata. Riprova.');
      confirmed = true;
      await load();
      requestAnimationFrame(() => {
        if (
          panel.current?.matches(':popover-open') &&
          document.activeElement === document.body
        )
          document
            .getElementById(`latest-notice-${readId}`)
            ?.querySelector<HTMLAnchorElement>('a')
            ?.focus();
      });
    } catch (e) {
      setError(
        confirmed
          ? 'Lettura salvata; aggiorna le notifiche per vedere il riepilogo.'
          : e instanceof Error
            ? e.message
            : 'Connessione non disponibile. Riprova.',
      );
    } finally {
      if (confirmed)
        window.dispatchEvent(new Event('lumio:notifications-changed'));
      pending.current = false;
      setBusy(false);
    }
  }
  const close = () => panel.current?.hidePopover();
  return (
    <div className="notification-control">
      <button
        ref={trigger}
        type="button"
        className="notification-bell"
        aria-controls={id}
        aria-expanded={open}
        popoverTarget={id}
        popoverTargetAction="toggle"
        aria-label={
          data
            ? `Notifiche, ${data.unread} non lette`
            : 'Notifiche, conteggio non disponibile'
        }
        onClick={() => {
          reposition();
          if (!panel.current?.matches(':popover-open')) refresh();
        }}
      >
        <Icon name="bell" />
        {!!data?.unread && (
          <span className="notification-count" aria-hidden="true">
            {data.unread > 99 ? '99+' : data.unread}
          </span>
        )}
      </button>
      <section
        ref={panel}
        id={id}
        popover="auto"
        className="notification-dropdown"
        aria-label="Ultime notifiche"
        tabIndex={-1}
        style={{
          top: position.top,
          right: `clamp(12px, ${position.right}px, max(12px, calc(100vw - 432px)))`,
        }}
        onToggle={(event) => {
          const opening = event.newState === 'open';
          setOpen(opening);
          if (opening) panel.current?.focus();
        }}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget) &&
            event.relatedTarget !== trigger.current
          )
            close();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
            trigger.current?.focus();
          }
        }}
      >
        <h2>Ultime notifiche</h2>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {!data && !error && <p role="status">Caricamento notifiche...</p>}
        {data?.items.length === 0 && (
          <p>Nessuna decisione amministrativa ricevuta.</p>
        )}
        <ul className="notification-latest">
          {data?.items.slice(0, 3).map((notice) => (
            <li
              className="notice-card"
              key={notice.id}
              id={`latest-notice-${notice.id}`}
            >
              <NoticeThumbnail
                key={`${notice.id}:${notice.thumbnailAvailable}`}
                id={notice.id}
                available={notice.thumbnailAvailable}
              />
              <div>
                <a
                  className="notice-card-link"
                  href={`/account#notice=${encodeURIComponent(notice.id)}&entry=${encodeURIComponent(notice.entryId)}`}
                  onClick={close}
                >
                  {notice.title}
                </a>
                <p>
                  {!notice.available
                    ? 'Opera non più disponibile'
                    : admissionStateLabel({
                        state: notice.currentState,
                        needsReview: notice.needsReview,
                      })}
                </p>
                {notice.reason && (
                  <p>
                    {notice.needsReview
                      ? 'Motivazione precedente: '
                      : 'Motivazione: '}
                    {notice.reason}
                  </p>
                )}
                <time dateTime={notice.createdAt}>
                  {new Date(notice.createdAt).toLocaleString('it-IT')}
                </time>
                <p>{notice.readAt ? 'Letta' : 'Non letta'}</p>
                {!notice.readAt && (
                  <button
                    className="notice-card-action"
                    type="button"
                    disabled={busy}
                    onClick={() => void markRead(notice.id)}
                  >
                    Segna come letta
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <a href="/account#notifications" onClick={close}>
          Vedi tutte
        </a>
      </section>
    </div>
  );
}
