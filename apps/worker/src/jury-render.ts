import { createJuryImage, InvalidJuryImage } from '@lumio/media/jury-image';
import { readJurySource, writeJuryCopy } from '@lumio/media/jury-storage';
import { juryTask, type JuryFailure, type JuryTask } from './jury-contract';

export class JuryRenderError extends Error {
  constructor(public readonly code: JuryFailure) {
    super(code);
  }
}
export async function renderJuryTask(input: JuryTask) {
  const task = juryTask.parse(input);
  let source: Buffer;
  try {
    source = await readJurySource(
      task.sourceKey,
      task.sourceBytes,
      task.sourceSha256,
    );
  } catch (error) {
    throw new JuryRenderError(
      error instanceof Error && error.message === 'SOURCE_INTEGRITY'
        ? 'SOURCE_INTEGRITY'
        : 'SOURCE_UNAVAILABLE',
    );
  }
  try {
    const image = await createJuryImage(source);
    const integrity = await writeJuryCopy(
      task.organizationId,
      task.id,
      image.png,
    );
    return {
      ...integrity,
      recipe: image.recipe,
      width: image.width,
      height: image.height,
      bitDepth: image.bitDepth,
    };
  } catch (error) {
    if (error instanceof InvalidJuryImage)
      throw new JuryRenderError('UNSUPPORTED_IMAGE');
    throw new JuryRenderError('PREPARATION_FAILED');
  }
}
