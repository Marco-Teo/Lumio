import '../../scripts/testing/preflight';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mediaRoot } from '@lumio/media/storage';
import { juryImageRecipe } from '@lumio/media/jury-image';
import { superviseJuryProcess } from '../../apps/worker/src/jury-process';
import { terminateJuryTree } from '../../apps/worker/src/jury-process-tree';

const input = {
  id: randomUUID(),
  organizationId: randomUUID(),
  token: randomUUID(),
  recipe: juryImageRecipe,
  sourceKey: `${randomUUID()}/original/${randomUUID()}`,
  sourceBytes: 1,
  sourceSha256: '0'.repeat(64),
};
const output = {
  recipe: juryImageRecipe,
  bytes: 100,
  sha256: '0'.repeat(64),
  width: 10,
  height: 10,
  bitDepth: 8,
};

test('jury process supervision stops owned trees before settling and distinguishes crash from resource limits', async (t) => {
  for (const mode of [
    'timeout',
    'success',
    'limit',
    'rss',
    'malformed',
    'disconnect',
    'crash',
  ] as const) {
    await t.test(mode, async () => {
      const directory = resolve(mediaRoot(), randomUUID());
      await mkdir(directory, { recursive: true });
      const file = resolve(directory, 'pids.json');
      // Dedicated synthetic processes only; never select a process by name.
      const code = `
        import {spawn} from 'node:child_process';
        import {writeFileSync} from 'node:fs';
        const child = ${mode !== 'crash'} ? spawn(process.execPath,['-e','setInterval(()=>{},1000)'], {stdio:'ignore',windowsHide:true}) : undefined;
        writeFileSync(${JSON.stringify(file)},JSON.stringify([process.pid,...(child ? [child.pid] : [])]));
        process.stdin.resume();
        setInterval(()=>{},1000);
        ${mode === 'success' ? `process.send({output:${JSON.stringify(output)}});` : ''}
        ${mode === 'limit' ? "process.send({failure:'RESOURCE_LIMIT'});" : ''}
        ${
          mode === 'rss'
            ? `
          process.memoryUsage.rss = () => 769 * 1024 * 1024;
          process.stdin[Symbol.asyncIterator] = () => ({ next: () => new Promise(()=>{}) });
          await import(${JSON.stringify(pathToFileURL(resolve('apps/worker/src/jury-child.ts')).href)});
        `
            : ''
        }
        ${mode === 'malformed' ? "process.send({output:{sourceKey:'must-not-be-exposed'}});" : ''}
        ${mode === 'disconnect' ? 'process.disconnect();' : ''}
        ${mode === 'crash' ? 'process.exit(7);' : ''}
      `;
      let pids: number[] = [];
      try {
        const work = superviseJuryProcess(
          [
            ...(mode === 'rss' ? ['--import', 'tsx'] : []),
            '--input-type=module',
            '--eval',
            code,
          ],
          input,
          1500,
        );
        if (mode === 'success') assert.deepEqual(await work, output);
        else
          await assert.rejects(work, {
            message:
              mode === 'timeout' || mode === 'limit' || mode === 'rss'
                ? 'RESOURCE_LIMIT'
                : 'PREPARATION_FAILED',
          });
        pids = JSON.parse(await readFile(file, 'utf8')) as number[];
        for (const pid of pids) {
          let alive = true;
          for (let n = 0; n < 50; n++) {
            try {
              process.kill(pid, 0);
            } catch (error) {
              assert.equal((error as NodeJS.ErrnoException).code, 'ESRCH');
              alive = false;
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          assert.equal(
            alive,
            false,
            `Owned process ${pid} survived supervision`,
          );
        }
      } finally {
        if (!pids.length)
          pids = JSON.parse(
            await readFile(file, 'utf8').catch(() => '[]'),
          ) as number[];
        for (const pid of pids) {
          try {
            process.kill(pid, 0);
            await terminateJuryTree(pid);
          } catch {
            /* already stopped */
          }
        }
        await rm(directory, { recursive: true, force: true });
      }
    });
  }
});
