import { afterEach, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import {
  link,
  mkdir,
  readdir,
  readFile,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { resolve } from 'node:path';
import { mediaKey, mediaRoot, readMedia, writeImmutable } from './storage';
import {
  juryCopyIntegrity,
  readJurySource,
  writeJuryCopy,
} from './jury-storage';

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, link: vi.fn(actual.link) };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it('a failed publication leaves no completed or partial file and can be retried', async () => {
  vi.stubEnv('LUMIO_TEST_MODE', '1');
  const org = randomUUID(),
    id = randomUUID();
  const directory = resolve(mediaRoot(), org, 'jury');
  try {
    vi.mocked(link).mockRejectedValueOnce(
      Object.assign(new Error('disk unavailable'), { code: 'ENOSPC' }),
    );
    await expect(writeJuryCopy(org, id, Buffer.from('copy'))).rejects.toThrow();
    expect(await readdir(directory)).toEqual([]);
    await writeJuryCopy(org, id, Buffer.from('copy'));
    expect(await readdir(directory)).toEqual([id]);
  } finally {
    await rm(resolve(mediaRoot(), org), { recursive: true, force: true });
  }
});
it('publishes immutable private copies atomically, including concurrent retries', async () => {
  vi.stubEnv('LUMIO_TEST_MODE', '1');
  const org = randomUUID(),
    id = randomUUID(),
    data = Buffer.alloc(80000, 53);
  const root = resolve(mediaRoot(), org),
    path = resolve(root, 'jury', id);
  try {
    await Promise.all([
      writeJuryCopy(org, id, data),
      writeJuryCopy(org, id, data),
    ]);
    expect(await readFile(path)).toEqual(data);
    expect(await readdir(resolve(root, 'jury'))).toEqual([id]);
    expect(await juryCopyIntegrity(org, id)).toEqual({
      bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    });
    await expect(
      writeJuryCopy(org, id, Buffer.from('different')),
    ).rejects.toThrow('JURY_IMMUTABLE_CONFLICT');
    expect(await readFile(path)).toEqual(data);
    // Existing participant/preview storage API cannot resolve jury copies.
    await expect(readMedia(`${org}/jury/${id}`)).rejects.toThrow(
      'Invalid media key',
    );
    await expect(writeJuryCopy('../outside', id, data)).rejects.toThrow(
      'INVALID_JURY_KEY',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it('recovers private partials left by a crashed writer without touching other assets', async () => {
  vi.stubEnv('LUMIO_TEST_MODE', '1');
  const org = randomUUID(),
    id = randomUUID(),
    revision = randomUUID();
  const root = resolve(mediaRoot(), org),
    directory = resolve(root, 'jury');
  try {
    await mkdir(directory, { recursive: true });
    const partial = resolve(directory, `.partial-${randomUUID()}`);
    await writeFile(partial, 'incomplete');
    await utimes(partial, new Date(0), new Date(0));
    await writeImmutable(
      mediaKey(org, revision, 'original'),
      Buffer.from('original'),
    );
    await writeImmutable(
      mediaKey(org, revision, 'preview'),
      Buffer.from('preview'),
    );
    await writeJuryCopy(org, id, Buffer.from('complete'));
    expect(await readdir(directory)).toEqual([id]);
    expect(
      (await readMedia(mediaKey(org, revision, 'original'))).toString(),
    ).toBe('original');
    expect(
      (await readMedia(mediaKey(org, revision, 'preview'))).toString(),
    ).toBe('preview');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it('checks bounded original length and checksum without altering original bytes', async () => {
  vi.stubEnv('LUMIO_TEST_MODE', '1');
  const org = randomUUID(),
    id = randomUUID(),
    data = Buffer.from('immutable source');
  const key = mediaKey(org, id, 'original'),
    hash = createHash('sha256').update(data).digest('hex');
  try {
    await writeImmutable(key, data);
    expect(await readJurySource(key, data.length, hash)).toEqual(data);
    await expect(readJurySource(key, data.length + 1, hash)).rejects.toThrow(
      'SOURCE_INTEGRITY',
    );
    await expect(
      readJurySource(key, data.length, '0'.repeat(64)),
    ).rejects.toThrow('SOURCE_INTEGRITY');
    await expect(
      readJurySource(mediaKey(org, id, 'preview'), data.length, hash),
    ).rejects.toThrow('SOURCE_UNAVAILABLE');
    expect(await readMedia(key)).toEqual(data);
  } finally {
    await rm(resolve(mediaRoot(), org), { recursive: true, force: true });
  }
});
