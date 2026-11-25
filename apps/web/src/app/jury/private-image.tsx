'use client';
// Private authenticated blobs must not pass through the image optimizer.
import { useEffect, useState } from 'react';
import { jurySectionPath } from '../../lib/jury-area';
import { maxPhotoPixels } from '@lumio/media/limits';

// Serial delivery within this tab respects B2.3a's two-transfer/account ceiling.
// No persistent cache. Other tabs still obey the authoritative server limiter.
let imageQueue: Promise<unknown> = Promise.resolve();
async function thumbnailBlob(blob: Blob) {
  // PNG dimensions are read without decoding the full image. Only an ephemeral
  // browser thumbnail is retained; the original private PNG is never persisted.
  const header = new DataView(await blob.slice(0, 24).arrayBuffer());
  const width = header.getUint32(16),
    height = header.getUint32(20);
  if (!width || !height || width * height > maxPhotoPixels)
    throw new Error('Immagine non supportata');
  const ratio = Math.min(1, 640 / Math.max(width, height));
  const bitmap = await createImageBitmap(blob, {
    resizeWidth: Math.max(1, Math.round(width * ratio)),
    resizeHeight: Math.max(1, Math.round(height * ratio)),
    resizeQuality: 'high',
  });
  const canvas = document.createElement('canvas');
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Miniatura non disponibile');
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) =>
          value
            ? resolve(value)
            : reject(new Error('Miniatura non disponibile')),
        'image/png',
      ),
    );
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}
export function PrivateImage({
  edition,
  section,
  asset,
  alt,
  denied,
  thumbnail = false,
}: {
  edition: string;
  section: string;
  asset: string;
  alt: string;
  denied: (message: string) => void;
  thumbnail?: boolean;
}) {
  const [source, setSource] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let objectUrl = '';
    const load = async () => {
      if (abort.signal.aborted) return;
      const response = await fetch(
        `${jurySectionPath(edition, section)}/images/${encodeURIComponent(asset)}`,
        {
          cache: 'no-store',
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(60000)]),
        },
      );
      if (abort.signal.aborted) return;
      if (!response.ok) {
        if ([401, 403, 404].includes(response.status))
          denied(
            'Accesso non disponibile o revocato. Verifica la sessione e il periodo di consultazione.',
          );
        throw new Error('Immagine non disponibile');
      }
      if (response.headers.get('content-type') !== 'image/png')
        throw new Error('Formato non previsto');
      const delivered = await response.blob();
      if (abort.signal.aborted) return;
      const blob = thumbnail ? await thumbnailBlob(delivered) : delivered;
      if (abort.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setSource(objectUrl);
    };
    imageQueue = imageQueue
      .catch(() => {})
      .then(load)
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => {
      abort.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [edition, section, asset, denied, thumbnail]);
  if (error)
    return (
      <span role="status">
        Immagine non disponibile. Riapri la sezione per riprovare.
      </span>
    );
  return source ? (
    <img src={source} alt={alt} draggable={false} />
  ) : (
    <span role="status">Caricamento fotografia…</span>
  );
}
