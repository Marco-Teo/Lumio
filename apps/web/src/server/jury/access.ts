import { z } from 'zod';
import { Prisma } from '@lumio/database';
import { openVerifiedJuryCopy } from '@lumio/media/jury-storage';
import { authentication } from '../auth';
import { database } from '../database';
import { AccessError } from '../authorization';
import {
  manage,
  CompetitionError,
  type CompetitionActor,
} from '../competitions';
import { juryOperation } from './preparation';

const imageSchema = z
  .object({
    assetId: z.uuid(),
    organizationId: z.uuid(),
    recipe: z.literal('jury-png-srgb-v1'),
    bytes: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const planSchema = z
  .object({
    releaseId: z.uuid(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    images: z.array(imageSchema).min(1),
  })
  .strict();
export const juryWorkSchema = z
  .object({
    code: z.uuidv4(),
    photos: z
      .array(
        z
          .object({
            position: z.number().int().min(1).max(100),
            assetId: z.uuid(),
          })
          .strict()
          .readonly(),
      )
      .min(1)
      .max(100)
      .readonly(),
  })
  .strict()
  .readonly();
const section = z.string().min(1).max(100);
export type JurySession = Readonly<{ id: string; sessionId: string }>;

export async function jurySession(headers: Headers): Promise<JurySession> {
  const active = await authentication().api.getSession({ headers });
  if (!active) throw new AccessError(401);
  if (!active.user.emailVerified || !active.user.twoFactorEnabled)
    throw new AccessError(
      403,
      'Verifica email e completa un accesso con autenticazione a due fattori.',
    );
  return { id: active.user.id, sessionId: active.session.id };
}

async function access<T>(
  actor: JurySession,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return juryOperation(() =>
    database().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
      return action(tx);
    }),
  );
}

export async function releaseJuryImages(
  actor: CompetitionActor & { sessionId: string },
  organizationId: string,
  editionId: string,
  input: unknown,
  signal?: AbortSignal,
) {
  const data = z
    .object({ editionVersion: z.number().int().positive() })
    .strict()
    .parse(input);
  const plan = await juryOperation(() =>
    manage(actor, organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<
        { plan: unknown }[]
      >`SELECT public.jury_release_plan(${organizationId},${editionId},${data.editionVersion}) AS plan`;
      return planSchema.parse(row.plan);
    }),
  );
  // No long-running DB transaction while hashing potentially large PNG files.
  // Re-check the immutable plan and administrative authorization under locks.
  for (const image of plan.images) {
    try {
      const file = await openVerifiedJuryCopy(
        image.organizationId,
        image.assetId,
        image,
        signal,
      );
      await file.close();
    } catch {
      throw new CompetitionError(
        409,
        'Rilascio non confermato: una copia è mancante o non integra. Richiedi una verifica al gestore del sistema.',
      );
    }
  }
  if (signal?.aborted)
    throw new CompetitionError(
      409,
      'Rilascio non confermato: richiesta interrotta.',
    );
  return juryOperation(() =>
    manage(actor, organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<
        { version: number }[]
      >`SELECT public.jury_release_confirm_authenticated(${organizationId},${editionId},${data.editionVersion},${plan.releaseId},${plan.fingerprint},${actor.sessionId}) AS version`;
      return { released: true, version: row.version } as const;
    }),
  );
}

export async function listJuryWorks(
  actor: JurySession,
  editionId: string,
  sectionCode: string,
  after?: string,
) {
  z.uuid().parse(editionId);
  section.parse(sectionCode);
  z.uuidv4().optional().parse(after);
  const rows = await access(actor, async (tx) => {
    const [row] = await tx.$queryRaw<
      { works: unknown }[]
    >`SELECT public.jury_works(${actor.sessionId},${editionId},${sectionCode},${after ?? null}::text) AS works`;
    return z.array(juryWorkSchema).max(51).parse(row.works);
  });
  const items = rows.slice(0, 50);
  return { items, next: rows.length > 50 ? items.at(-1)!.code : null };
}

async function photoContext(
  actor: JurySession,
  editionId: string,
  sectionCode: string,
  assetId: string,
) {
  return access(actor, async (tx) => {
    const [row] = await tx.$queryRaw<
      { image: unknown }[]
    >`SELECT public.jury_image_context(${actor.sessionId},${editionId},${sectionCode},${assetId}) AS image`;
    return imageSchema.parse(row.image);
  });
}

export async function juryImageFile(
  actor: JurySession,
  editionId: string,
  sectionCode: string,
  assetId: string,
  signal?: AbortSignal,
) {
  z.uuid().parse(editionId);
  section.parse(sectionCode);
  z.uuid().parse(assetId);
  const image = await photoContext(actor, editionId, sectionCode, assetId);
  let file;
  try {
    file = await openVerifiedJuryCopy(
      image.organizationId,
      image.assetId,
      image,
      signal,
    );
  } catch {
    throw new AccessError(404);
  }
  try {
    const confirmed = await photoContext(
      actor,
      editionId,
      sectionCode,
      assetId,
    );
    if (
      confirmed.sha256 !== image.sha256 ||
      confirmed.bytes !== image.bytes ||
      confirmed.organizationId !== image.organizationId
    )
      throw new AccessError(404);
    // This last SQL check/commit is the admission point. No DB locks or promises
    // of retroactively recalling bytes are held for a long-running download.
    return { file, bytes: confirmed.bytes };
  } catch (error) {
    await file.close();
    throw error;
  }
}
