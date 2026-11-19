import { z } from 'zod';
import { juryImageRecipe } from '@lumio/media/jury-image';
import { maxPhotoBytes, maxPhotoPixels } from '@lumio/media/limits';

export const juryTask = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    token: z.uuid(),
    recipe: z.literal(juryImageRecipe),
    sourceKey: z.string().regex(/^[a-f0-9-]{36}\/original\/[a-f0-9-]{36}$/),
    sourceBytes: z.number().int().positive().max(maxPhotoBytes),
    sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
  .superRefine((task, ctx) => {
    if (!task.sourceKey.startsWith(`${task.organizationId}/original/`))
      ctx.addIssue({ code: 'custom', message: 'Invalid source tenant' });
  });
export const juryOutput = z
  .object({
    recipe: z.literal(juryImageRecipe),
    bytes: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    bitDepth: z.union([z.literal(8), z.literal(16)]),
  })
  .strict()
  .refine((image) => image.width * image.height <= maxPhotoPixels);
export type JuryTask = z.infer<typeof juryTask>;
export type JuryOutput = z.infer<typeof juryOutput>;
export const juryFailures = [
  'SOURCE_UNAVAILABLE',
  'SOURCE_INTEGRITY',
  'UNSUPPORTED_IMAGE',
  'RESOURCE_LIMIT',
  'PREPARATION_FAILED',
] as const;
export type JuryFailure = (typeof juryFailures)[number];
