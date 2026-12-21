'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { boundZoom } from '../../lib/jury-area';
import { PrivateImage } from './private-image';
import { VotePanel } from './vote-panel';
import { AnonymousCode } from './anonymous-code';
import type { CurrentVote } from '../../lib/jury-vote-client';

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
  observed,
  riskChanged,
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
  observed: (value: CurrentVote) => void;
  riskChanged: (risk: boolean) => void;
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
  const portfolio = photos.filter((item) => item.code === photo.code);
  const leave = useRef<() => boolean>(() => true);
  const guard = useCallback((fn: () => boolean) => {
    leave.current = fn;
  }, []);
  function requestClose() {
    if (leave.current()) close();
  }
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    viewport.current?.focus();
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
    if (photos[to].code !== photo.code && !leave.current()) return;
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
  const screenLabel = isFullscreen
    ? 'Esci dallo schermo intero'
    : 'Schermo intero';
  return (
    <dialog
      ref={dialog}
      className="jury-viewer"
      aria-labelledby="jury-photo-title"
      onCancel={(event) => {
        event.preventDefault();
        if (document.fullscreenElement) void fullscreen();
        else requestClose();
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
            <h2 id="jury-photo-title">
              Opera <AnonymousCode code={photo.code} />
            </h2>
            <p>
              <span>{sectionName}</span> · Sequenza fotografie: {index + 1} di{' '}
              {photos.length}
              {more ? ' caricate' : ''}
            </p>
            <p>
              Nel portfolio: fotografia{' '}
              {portfolio.findIndex((item) => item.assetId === photo.assetId) +
                1}{' '}
              di {portfolio.length}.
            </p>
          </div>
          <button onClick={requestClose} aria-label="Torna alla griglia">
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z" />
            </svg>
            Griglia
          </button>
        </div>
        <div
          className="jury-viewport"
          ref={viewport}
          aria-describedby="jury-help"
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
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="M13 3l-7 7 7 7" />
            </svg>
            <span>Precedente</span>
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
          <button
            onClick={reset}
            title="Ripristina zoom"
            aria-label="Ripristina zoom"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="M3 3v6h6M3 9a7 7 0 1 1 1 5" />
            </svg>
          </button>
          <button
            onClick={() => void fullscreen()}
            aria-label={screenLabel}
            title={screenLabel}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path
                d={
                  isFullscreen
                    ? 'M2 7h5V2M13 2v5h5M18 13h-5v5M7 18v-5H2'
                    : 'M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5'
                }
              />
            </svg>
            <span>{screenLabel}</span>
          </button>
          <button
            disabled={index === photos.length - 1}
            onClick={() => navigate(index + 1)}
          >
            <span>Successiva</span>
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="M7 3l7 7-7 7" />
            </svg>
          </button>
        </div>
        <VotePanel
          key={photo.code}
          edition={edition}
          section={section}
          code={photo.code}
          photoCount={photos.filter((p) => p.code === photo.code).length}
          denied={denied}
          observed={observed}
          guard={guard}
          riskChanged={riskChanged}
        />
        <p id="jury-help" className="jury-viewer-help">
          Trascina per spostare la foto ingrandita. Su touch usa due dita per lo
          zoom. Usa Esc per uscire.
        </p>
        {fullError && <p role="status">{fullError}</p>}
      </div>
    </dialog>
  );
}
