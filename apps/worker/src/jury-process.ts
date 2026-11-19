import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  juryFailures,
  juryOutput,
  type JuryOutput,
  type JuryTask,
} from './jury-contract';
import { JuryRenderError } from './jury-render';
import { terminateJuryTree } from './jury-process-tree';

const resultSchema = z.union([
  z.object({ output: juryOutput }).strict(),
  z.object({ failure: z.enum(juryFailures) }).strict(),
]);

// Internal supervision boundary, also exercised with actual process fixtures.
// No HTTP input chooses the executable, arguments or deadline.
export function superviseJuryProcess(
  args: readonly string[],
  input: JuryTask,
  milliseconds = 35000,
): Promise<JuryOutput> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = {};
    for (const name of [
      'PATH',
      'SystemRoot',
      'WINDIR',
      'TEMP',
      'TMP',
      'HOME',
      'MEDIA_ROOT',
      'NODE_ENV',
      'LUMIO_LOCAL_TEST',
      'LUMIO_TEST_MODE',
    ]) {
      if (process.env[name] !== undefined) env[name] = process.env[name];
    }
    const child = spawn(process.execPath, [...args], {
      env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
    });
    let result: z.infer<typeof resultSchema> | undefined;
    let failure: JuryRenderError | undefined;
    let closed = false;
    let cleanup: Promise<void> | undefined;
    const settle = () => {
      if (!closed || !cleanup) return;
      void cleanup.then(
        () => {
          if (failure) reject(failure);
          else if (result && 'output' in result) resolve(result.output);
          else
            reject(
              new JuryRenderError(
                result && 'failure' in result
                  ? result.failure
                  : 'PREPARATION_FAILED',
              ),
            );
        },
        () => reject(new JuryRenderError('PREPARATION_FAILED')),
      );
    };
    const stop = () => {
      clearTimeout(timeout);
      cleanup ??= (
        child.pid ? terminateJuryTree(child.pid) : Promise.resolve()
      ).catch(() => {
        // Fail closed if tree cleanup is unavailable; unblock the owned root.
        failure = new JuryRenderError('PREPARATION_FAILED');
        child.kill('SIGKILL');
        throw failure;
      });
      void cleanup.catch(() => {});
      settle();
    };
    const timeout = setTimeout(() => {
      failure = new JuryRenderError('RESOURCE_LIMIT');
      stop();
    }, milliseconds);
    child.on('message', (value: unknown) => {
      if (result || failure) return;
      try {
        if (JSON.stringify(value).length > 4096)
          throw new Error('INVALID_RESULT');
        result = resultSchema.parse(value);
      } catch {
        failure = new JuryRenderError('PREPARATION_FAILED');
      }
      stop();
    });
    child.on('error', () => {
      failure = new JuryRenderError('PREPARATION_FAILED');
      stop();
    });
    child.on('disconnect', () => {
      if (!result && !failure) {
        failure = new JuryRenderError('PREPARATION_FAILED');
        stop();
      }
    });
    child.on('close', () => {
      closed = true;
      // With no acknowledged result, an exit/signal is a crash, not an OOM claim.
      if (!result && !failure)
        failure = new JuryRenderError('PREPARATION_FAILED');
      stop();
    });
    const stdin = child.stdin;
    if (!stdin) {
      failure = new JuryRenderError('PREPARATION_FAILED');
      stop();
      return;
    }
    stdin.on('error', () => {
      /* Exit/timeout handles broken input pipes. */
    });
    stdin.end(JSON.stringify(input));
  });
}

export function runJuryProcess(task: JuryTask) {
  return superviseJuryProcess(
    [
      '--import',
      'tsx',
      fileURLToPath(new URL('./jury-child.ts', import.meta.url)),
    ],
    task,
  );
}
