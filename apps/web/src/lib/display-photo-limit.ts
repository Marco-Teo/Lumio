import { bytesPerMiB } from '@lumio/media/limits';
// Keep both the displayed limit and the editable MiB value lossless.
export function displayPhotoLimit(bytes: number) {
  if (bytes % bytesPerMiB === 0) return bytes / bytesPerMiB + ' MiB';
  if (bytes % 10000 === 0)
    return (bytes / 1000000).toLocaleString('it-IT') + ' MB';
  return bytes.toLocaleString('it-IT') + ' byte';
}
