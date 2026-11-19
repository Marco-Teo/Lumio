// Server-only private storage operations; deliberately separate from readMedia.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, mkdir, open, readdir, stat, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { mediaRoot } from './storage';
import { maxPhotoBytes } from './limits';

function juryPath(organizationId: string, assetId: string) {
  if (![organizationId, assetId].every((id) => /^[a-f0-9-]{36}$/.test(id)))
    throw new Error('INVALID_JURY_KEY');
  return resolve(mediaRoot(), organizationId, 'jury', assetId);
}
export async function readJurySource(
  key: string,
  bytes: number,
  sha256: string,
) {
  if (!/^[a-f0-9-]{36}\/original\/[a-f0-9-]{36}$/.test(key))
    throw new Error('SOURCE_UNAVAILABLE');
  const file = await open(resolve(mediaRoot(), ...key.split('/')), 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size !== bytes || info.size > maxPhotoBytes)
      throw new Error('SOURCE_INTEGRITY');
    // Bound allocation even if another process illegally changes the source.
    const source = Buffer.alloc(bytes);
    let offset = 0;
    while (offset < bytes) {
      const read = await file.read(source, offset, bytes - offset, offset);
      if (!read.bytesRead) throw new Error('SOURCE_INTEGRITY');
      offset += read.bytesRead;
    }
    const extra = await file.read(Buffer.alloc(1), 0, 1, bytes);
    if (
      extra.bytesRead ||
      createHash('sha256').update(source).digest('hex') !== sha256
    )
      throw new Error('SOURCE_INTEGRITY');
    return source;
  } finally {
    await file.close();
  }
}
export async function juryCopyIntegrity(
  organizationId: string,
  assetId: string,
) {
  const path = juryPath(organizationId, assetId);
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const part of createReadStream(path)) {
    const chunk = part as Buffer;
    bytes += chunk.length;
    hash.update(chunk);
  }
  return { bytes, sha256: hash.digest('hex') };
}

export async function writeJuryCopy(
  organizationId: string,
  assetId: string,
  bytes: Uint8Array,
) {
  const path = juryPath(organizationId, assetId);
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  // A killed process may leave only a private partial. Never touch originals,
  // previews or completed copies. 10 minutes exceeds the render/lease deadlines.
  for (const name of await readdir(directory)) {
    if (!/^\.partial-[a-f0-9-]{36}$/.test(name)) continue;
    const stale = resolve(directory, name);
    try {
      if ((await stat(stale)).mtimeMs < Date.now() - 600000)
        await unlink(stale);
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ))
        throw error;
    }
  }
  const partial = resolve(directory, `.partial-${randomUUID()}`);
  const hash = createHash('sha256').update(bytes).digest('hex');
  try {
    const file = await open(partial, 'wx', 0o600);
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      // Atomic publish without replacement. Requires a local filesystem with
      // hard links (NTFS/ext4); unsupported filesystems fail closed.
      await link(partial, path);
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'EEXIST'
      ))
        throw error;
    }
    const stored = await juryCopyIntegrity(organizationId, assetId);
    if (stored.bytes !== bytes.byteLength || stored.sha256 !== hash)
      throw new Error('JURY_IMMUTABLE_CONFLICT');
    return stored;
  } finally {
    await unlink(partial).catch((error: unknown) => {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ))
        throw error;
    });
  }
}
