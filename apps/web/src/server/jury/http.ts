import { Readable, PassThrough } from 'node:stream';
import { errorResponse } from '../competitions/http';
import { jurySession, juryImageFile } from './access';
import { reserveJuryTransfer } from './transfer-limit';

export const juryHeaders = {
  'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
  Vary: 'Cookie',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; sandbox",
};
export function juryError(error: unknown) {
  const response = errorResponse(error);
  for (const [name, value] of Object.entries(juryHeaders))
    response.headers.set(name, value);
  return response;
}
export function juryBody(stream: Readable) {
  // The default toWeb size is per chunk; use bytes so a slow client cannot
  // queue an entire full-resolution PNG in the bridge before reading it.
  return Readable.toWeb(stream, {
    strategy: {
      highWaterMark: 65536,
      size: (chunk: Uint8Array) => chunk.byteLength,
    },
  }) as ReadableStream<Uint8Array>;
}
export async function juryImageResponse(
  request: Request,
  params: { editionId: string; sectionCode: string; assetId: string },
  head = false,
) {
  let release = () => {};
  try {
    const actor = await jurySession(request.headers);
    release = reserveJuryTransfer(actor.id);
    const { file, bytes } = await juryImageFile(
      actor,
      params.editionId,
      params.sectionCode,
      params.assetId,
      request.signal,
    );
    const headers = {
      ...juryHeaders,
      'Content-Type': 'image/png',
      'Content-Disposition': 'inline; filename="jury.png"',
      'Content-Length': String(bytes),
    };
    if (head || request.signal.aborted) {
      await file.close();
      release();
      return new Response(null, {
        status: request.signal.aborted ? 499 : 200,
        headers,
      });
    }
    const stream = file.createReadStream({ start: 0, autoClose: true });
    const delivery = new PassThrough();
    // Never propagate filesystem error text (which can contain private paths).
    stream.on('error', () =>
      delivery.destroy(new Error('JURY_COPY_UNAVAILABLE')),
    );
    delivery.once('close', () => stream.destroy());
    stream.pipe(delivery);
    const abort = () => delivery.destroy();
    request.signal.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, 300000);
    const completed = () => {
      clearTimeout(timeout);
      release();
      request.signal.removeEventListener('abort', abort);
    };
    delivery.once('end', completed);
    delivery.once('close', completed);
    return new Response(juryBody(delivery), { headers });
  } catch (error) {
    release();
    return juryError(error);
  }
}
