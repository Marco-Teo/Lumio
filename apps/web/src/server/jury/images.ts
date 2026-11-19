import { z } from 'zod';
import { manage, type CompetitionActor } from '../competitions';
import { juryOperation } from './preparation';

export async function prepareJuryImages(
  actor: CompetitionActor,
  organizationId: string,
  editionId: string,
  input: unknown,
) {
  const data = z
    .object({
      editionVersion: z.number().int().positive(),
      retryFailed: z.boolean().default(false),
    })
    .strict()
    .parse(input);
  return juryOperation(() =>
    manage(actor, organizationId, async (tx) => {
      const [result] = await tx.$queryRaw<
        { created: number }[]
      >`SELECT public.jury_prepare_images(${organizationId},${editionId},${data.editionVersion},${data.retryFailed}) AS created`;
      return { created: result.created, released: false } as const;
    }),
  );
}
