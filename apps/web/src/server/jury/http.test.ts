import { expect, it } from 'vitest';
import { Readable } from 'node:stream';
import { juryBody } from './http';

it('applies byte-based backpressure for large private photographs and closes on cancellation', async () => {
  let produced = 0;
  const source = Readable.from(
    (function* () {
      for (let index = 0; index < 1000; index++) {
        produced++;
        yield Buffer.alloc(65536, index % 256);
      }
    })(),
    { objectMode: false, highWaterMark: 65536 },
  );
  const body = juryBody(source);
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(produced).toBeLessThan(8);
  const reader = body.getReader();
  expect((await reader.read()).value?.byteLength).toBe(65536);
  await reader.cancel();
  expect(source.destroyed).toBe(true);
});
