'use client';
import { useEffect, useRef, useState } from 'react';
import { boundZoom } from '../../lib/jury-area';
import { PrivateImage } from './private-image';

export type GalleryPhoto = { code: string; assetId: string; position: number };
export function PhotoViewer({
  photos,
  index,
  sectionName,
  edition,
  section,
  next,
  more,
  close,
  denied,
}: {
  photos: GalleryPhoto[];
  index: number;
  sectionName: string;
  edition: string;
  section: string;
  next: (index: number) => void;
  more: boolean;
  close: () => void;
  denied: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [fullError, setFullError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ distance: 0, zoom: 1 });
  const photo = photos[index];
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const content = frame.current!;
    const changed = () =>
      setIsFullscreen(document.fullscreenElement === content);
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      if (document.fullscreenElement === content)
        void document.exitFullscreen().catch(() => {});
      node.close();
      document.body.style.overflow = original;
    };
  }, []);
  function reset() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    pointers.current.clear();
  }
  function navigate(to: number) {
    reset();
    next(to);
  }
  function changeZoom(value: number) {
    setZoom(boundZoom(value));
    setPan({ x: 0, y: 0 });
  }
  function clampPan(x: number, y: number) {
    const rect = viewport.current!.getBoundingClientRect();
    const maxX = (rect.width * (zoom - 1)) / 2,
      maxY = (rect.height * (zoom - 1)) / 2;
    setPan({
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    });
  }
  async function fullscreen() {
    setFullError('');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (frame.current?.requestFullscreen)
        await frame.current.requestFullscreen();
      else setFullError('Schermo intero non supportato da questo browser.');
    } catch {
      setFullError(
        'Schermo intero non disponibile. Puoi continuare in questa finestra.',
      );
    }
  }
  return (
    <dialog
      ref={dialog}
      className="jury-viewer"
      aria-labelledby="jury-photo-title"
      onCancel={(event) => {
        event.preventDefault();
        if (document.fullscreenElement) void fullscreen();
        else close();
      }}
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLButtonElement ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey
        )
          return;
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          changeZoom(zoom + 0.5);
        }
        if (event.key === '-') {
          event.preventDefault();
          changeZoom(zoom - 0.5);
        }
        if (
          zoom === 1 &&
          event.key === 'ArrowRight' &&
          index < photos.length - 1
        ) {
          event.preventDefault();
          navigate(index + 1);
        }
        if (zoom === 1 && event.key === 'ArrowLeft' && index > 0) {
          event.preventDefault();
          navigate(index - 1);
        }
      }}
    >
      <div ref={frame} className="jury-viewer-frame">
        <div className="jury-viewer-bar">
          <div>
            <h2 id="jury-photo-title">Opera {photo.code}</h2>
            <p>
              {sectionName} · {index + 1} di {photos.length}
              {more ? ' caricate' : ''}
            </p>
          </div>
          <button onClick={close}>Torna alla griglia</button>
        </div>
        <div
          className="jury-viewport"
          ref={viewport}
          tabIndex={0}
          aria-label="Fotografia: usa più e meno per lo zoom, frecce per cambiare fotografia senza zoom"
          onPointerDown={(event) => {
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              /* Capture may be unavailable after a pointer cancellation. */
            }
            pointers.current.set(event.pointerId, {
              x: event.clientX,
              y: event.clientY,
            });
            const points = [...pointers.current.values()];
            if (points.length === 2)
              gesture.current = {
                distance: Math.hypot(
                  points[0].x - points[1].x,
                  points[0].y - points[1].y,
                ),
                zoom,
              };
          }}
          onPointerMove={(event) => {
            const old = pointers.current.get(event.pointerId);
            if (!old) return;
            pointers.current.set(event.pointerId, {
              x: event.clientX,
              y: event.clientY,
            });
            const points = [...pointers.current.values()];
            if (points.length === 2 && gesture.current.distance > 0) {
              setZoom(
                boundZoom(
                  (gesture.current.zoom *
                    Math.hypot(
                      points[0].x - points[1].x,
                      points[0].y - points[1].y,
                    )) /
                    gesture.current.distance,
                ),
              );
              setPan({ x: 0, y: 0 });
            } else if (points.length === 1 && zoom > 1)
              clampPan(
                pan.x + event.clientX - old.x,
                pan.y + event.clientY - old.y,
              );
          }}
          onPointerUp={(event) => pointers.current.delete(event.pointerId)}
          onPointerCancel={(event) => pointers.current.delete(event.pointerId)}
          onLostPointerCapture={(event) =>
            pointers.current.delete(event.pointerId)
          }
        >
          <div
            className="jury-photo-plane"
            style={{
              transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})`,
            }}
          >
            <PrivateImage
              key={photo.assetId}
              edition={edition}
              section={section}
              asset={photo.assetId}
              alt={`Opera ${photo.code}, fotografia ${photo.position}`}
              denied={denied}
            />
          </div>
        </div>
        <div className="jury-viewer-controls">
          <button disabled={index === 0} onClick={() => navigate(index - 1)}>
            Precedente
          </button>
          <button
            disabled={zoom <= 1}
            onClick={() => changeZoom(zoom - 0.5)}
            aria-label="Riduci zoom"
          >
            −
          </button>
          <output aria-live="polite">{Math.round(zoom * 100)}%</output>
          <button
            disabled={zoom >= 6}
            onClick={() => changeZoom(zoom + 0.5)}
            aria-label="Aumenta zoom"
          >
            +
          </button>
          <button onClick={reset}>Ripristina zoom</button>
          <button onClick={() => void fullscreen()}>
            {isFullscreen ? 'Esci dallo schermo intero' : 'Schermo intero'}
          </button>
          <button
            disabled={index === photos.length - 1}
            onClick={() => navigate(index + 1)}
          >
            Successiva
          </button>
        </div>
        <p className="jury-viewer-help">
          Trascina per spostare la foto ingrandita. Su touch usa due dita per lo
          zoom. Escape per uscire. Nessun voto viene registrato.
        </p>
        {fullError && <p role="status">{fullError}</p>}
      </div>
    </dialog>
  );
}
