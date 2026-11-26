'use client';
import { useState } from 'react';
import { LumioDialog } from '../components/lumio-dialog';
export function ReviewPreview({
  url,
  position,
}: {
  url: string;
  position: number;
}) {
  const [open, setOpen] = useState(false),
    [failed, setFailed] = useState(false);
  return (
    <div className="review-preview">
      <button
        className="private-preview-button"
        type="button"
        aria-label={`Ingrandisci anteprima privata della fotografia ${position}`}
        onClick={() => setOpen(true)}
      >
        <img
          src={url}
          loading="lazy"
          alt={`Anteprima privata della fotografia ${position}`}
        />
      </button>
      <p className="field-hint">Seleziona la fotografia per ingrandirla.</p>
      {open && (
        <LumioDialog
          title={`Anteprima privata della fotografia ${position}`}
          closeLabel="Chiudi anteprima"
          onClose={() => {
            setOpen(false);
            setFailed(false);
          }}
        >
          {failed ? (
            <p role="alert">
              Anteprima non disponibile. Verifica il tuo accesso e aggiorna le
              opere.
            </p>
          ) : (
            <img
              className="review-enlarged"
              src={url}
              alt={`Fotografia ${position} ingrandita`}
              onError={() => setFailed(true)}
            />
          )}
        </LumioDialog>
      )}
    </div>
  );
}
