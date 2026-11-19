// No credentials, image buffers or source metadata cross the IPC boundary.
import { renderJuryTask, JuryRenderError } from './jury-render';
import { juryTask } from './jury-contract';
import { terminateJuryTree } from './jury-process-tree';

let reported = false;
function report(value: unknown) {
  if (reported) return;
  reported = true;
  // Stay alive until the supervisor has terminated the entire process tree.
  process.send?.(value);
}
process.on('disconnect', () => {
  void terminateJuryTree(process.pid).catch(() => process.exit(1));
});
setTimeout(() => report({ failure: 'RESOURCE_LIMIT' }), 30000);
setInterval(() => {
  // Soft RSS guard only. Native allocations can overshoot between samples.
  if (process.memoryUsage.rss() > 768 * 1024 * 1024)
    report({ failure: 'RESOURCE_LIMIT' });
}, 100);
try {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    const chunk = part as Buffer;
    size += chunk.length;
    if (size > 4096) throw new Error('INVALID_CONTEXT');
    chunks.push(chunk);
  }
  const task = juryTask.parse(
    JSON.parse(Buffer.concat(chunks).toString('utf8')),
  );
  report({ output: await renderJuryTask(task) });
} catch (error) {
  report({
    failure:
      error instanceof JuryRenderError ? error.code : 'PREPARATION_FAILED',
  });
}
