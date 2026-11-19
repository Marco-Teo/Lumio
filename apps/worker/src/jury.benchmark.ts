// Synthetic local benchmark only; fresh process per scenario, no DB or Redis.
import { randomUUID, createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from '../../../packages/media/node_modules/sharp/dist/index.mjs';
import { mediaKey, mediaRoot, writeImmutable } from '@lumio/media/storage';
import { juryImageRecipe } from '@lumio/media/jury-image';
import { renderJuryTask } from './jury-render';

if (process.env.NODE_ENV === 'production')
  throw new Error('Local synthetic benchmark only');
process.env.LUMIO_TEST_MODE = '1';
const scenario = process.argv[2] ?? 'noise';
if (!['noise', '40mp16'].includes(scenario))
  throw new Error('Expected noise or 40mp16');
const organizationId = randomUUID(),
  id = randomUUID(),
  revision = randomUUID();
try {
  let source: Buffer;
  if (scenario === 'noise') {
    const pixels = Buffer.alloc(8000 * 5000 * 3);
    let state = 123456789;
    for (let n = 0; n < pixels.length; n++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      pixels[n] = state & 255;
    }
    source = await sharp(pixels, {
      raw: { width: 8000, height: 5000, channels: 3 },
    })
      .jpeg({ quality: 60 })
      .toBuffer();
  } else {
    source = await sharp({
      create: { width: 8000, height: 5000, channels: 3, background: '#7491ab' },
    })
      .toColourspace('rgb16')
      .png()
      .toBuffer();
  }
  const sourceKey = mediaKey(organizationId, revision, 'original');
  await writeImmutable(sourceKey, source);
  const started = performance.now();
  const output = await renderJuryTask({
    id,
    organizationId,
    token: randomUUID(),
    recipe: juryImageRecipe,
    sourceKey,
    sourceBytes: source.length,
    sourceSha256: createHash('sha256').update(source).digest('hex'),
  });
  console.info(
    JSON.stringify({
      scenario,
      inputBytes: source.length,
      outputBytes: output.bytes,
      milliseconds: Math.round(performance.now() - started),
      peakRssKiB: process.resourceUsage().maxRSS,
      bitDepth: output.bitDepth,
    }),
  );
} finally {
  await rm(resolve(mediaRoot(), organizationId), {
    recursive: true,
    force: true,
  });
}
