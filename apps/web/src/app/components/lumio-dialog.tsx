'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
export function LumioDialog({
  title,
  children,
  onClose,
  closeLabel = 'Chiudi',
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    close = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    const node = dialog.current!;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    node.showModal();
    close.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      node.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  return (
    <dialog
      className="lumio-dialog"
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-heading">
        <h2 id={id}>{title}</h2>
        <button ref={close} type="button" disabled={busy} onClick={onClose}>
          {closeLabel}
        </button>
      </div>
      {children}
    </dialog>
  );
}
