import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { createDatabase, type PrismaClient } from '@lumio/database';
import { redisConnection } from '@lumio/jobs';
import { juryOutput, juryTask } from './jury-contract';
import { runJuryProcess } from './jury-process';
import { JuryRenderError } from './jury-render';

const jobSchema = z
  .object({ id: z.uuid(), generation: z.number().int().positive() })
  .strict();
export async function processJuryImage(db: PrismaClient, input: unknown) {
  const job = jobSchema.parse(input);
  const [row] = await db.$queryRaw<
    { context: unknown }[]
  >`SELECT public.jury_image_claim(${job.id},${job.generation}) AS context`;
  if (!row?.context) return;
  const task = juryTask.parse(row.context);
  try {
    const output = juryOutput.parse(await runJuryProcess(task));
    const [result] = await db.$queryRaw<
      { applied: boolean }[]
    >`SELECT public.jury_image_finish(${task.id},${task.token},${JSON.stringify(output)}::jsonb,NULL::text) AS applied`;
    if (!result?.applied) throw new JuryRenderError('PREPARATION_FAILED');
  } catch (error) {
    const code =
      error instanceof JuryRenderError ? error.code : 'PREPARATION_FAILED';
    await db.$queryRaw`SELECT public.jury_image_finish(${task.id},${task.token},NULL::jsonb,${code})`;
    // Retry state/deadlines are durable in PostgreSQL, not only Redis.
  }
}

export function startJuryRuntime(options: {
  databaseUrl: string;
  redisUrl: string;
  queue: string;
  pollMilliseconds?: number;
}) {
  const db = createDatabase(options.databaseUrl);
  const producer = new Redis(redisConnection(options.redisUrl));
  const consumer = new Redis(redisConnection(options.redisUrl, true));
  const queue = new Queue(options.queue, { connection: producer });
  const worker = new Worker(
    options.queue,
    async (job) => {
      try {
        await processJuryImage(db, job.data);
      } catch {
        // Queue persistence must never receive raw database/context exceptions.
        throw new Error('PREPARATION_FAILED');
      }
    },
    {
      connection: consumer,
      concurrency: 1,
    },
  );
  // Do not emit SQL/codec/Redis exception text or identifiers to logs.
  let warnedAt = 0;
  function warn() {
    if (Date.now() - warnedAt < 10000) return;
    warnedAt = Date.now();
    console.warn(JSON.stringify({ event: 'jury.preparation_deferred' }));
  }
  producer.on('error', warn);
  consumer.on('error', warn);
  queue.on('error', warn);
  worker.on('error', warn);
  let busy = false,
    closing = false;
  async function dispatchOnce() {
    if (busy || closing) return;
    busy = true;
    try {
      const rows = await db.$queryRaw<
        unknown[]
      >`SELECT * FROM public.jury_image_jobs()`;
      for (const row of rows) {
        const job = jobSchema.parse(row),
          id = `${job.id}-${job.generation}`;
        let existing = await queue.getJob(id);
        if (
          existing &&
          ['completed', 'failed'].includes(await existing.getState())
        ) {
          await existing.remove();
          existing = undefined;
        }
        if (!existing)
          await queue.add('jury.prepare', job, {
            jobId: id,
            removeOnComplete: true,
            removeOnFail: { count: 100 },
            attempts: 5,
            backoff: { type: 'exponential', delay: 1000 },
          });
      }
    } catch {
      warn();
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(
    () => void dispatchOnce(),
    options.pollMilliseconds ?? 1000,
  );
  void dispatchOnce();
  return {
    dispatchOnce,
    async ready() {
      await db.$queryRaw`SELECT 1 FROM public.jury_image_jobs() LIMIT 1`;
      await queue.getJobCounts('waiting');
    },
    async close() {
      closing = true;
      clearInterval(timer);
      while (busy) await new Promise((resolve) => setTimeout(resolve, 20));
      await worker.close();
      await queue.close();
      producer.disconnect();
      consumer.disconnect();
      await db.$disconnect();
    },
  };
}
