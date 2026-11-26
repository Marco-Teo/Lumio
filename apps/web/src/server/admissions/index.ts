import { z } from 'zod';
import { readMedia, mediaKey } from '@lumio/media/storage';
import { Prisma } from '@lumio/database';
import {
  admissionDecisionSchema,
  admissionNoticeSchema,
  workReviewsSchema,
  reviewCandidatesSchema,
  admissionOwnerStateSchema,
  admissionFeedSchema,
} from '../../lib/admissions';
import {
  manage,
  CompetitionError,
  type CompetitionActor,
} from '../competitions';
import { database } from '../database';
import { AccessError } from '../authorization';
import { juryOperation } from '../jury/preparation';
export function reviewCandidates(
  actor: CompetitionActor,
  org: string,
  edition: string,
  version: number,
) {
  return juryOperation(() =>
    manage(actor, org, async (tx) => {
      const [{ items }] = await tx.$queryRaw<
        { items: unknown }[]
      >`SELECT admission_candidates(${org},${edition},${version}) AS items`;
      return reviewCandidatesSchema.parse(items);
    }),
  );
}

export async function admissionOperation<T>(action: () => Promise<T>) {
  try {
    return await action();
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2010'
    ) {
      const detail = z
        .object({
          driverAdapterError: z.object({
            cause: z.object({
              originalCode: z.literal('P0001'),
              originalMessage: z.string(),
            }),
          }),
        })
        .safeParse(error.meta);
      const code = detail.success
        ? detail.data.driverAdapterError.cause.originalMessage
        : '';
      if (code === 'ADMISSION_UNAVAILABLE') throw new AccessError(404);
      const messages: Record<string, string> = {
        ADMISSION_STALE:
          'L’opera o la decisione è cambiata. Ricarica i dati prima di decidere.',
        ADMISSION_FROZEN:
          'Quest’opera è già congelata: la decisione non può essere modificata.',
        ADMISSION_TECHNICAL:
          'Completa le fotografie e attendi la verifica tecnica prima dell’ammissione.',
        ADMISSION_REASON:
          'Indica una motivazione del rifiuto, fino a 2000 caratteri.',
      };
      const message = messages[code];
      if (message) throw new CompetitionError(409, message);
    }
    throw error;
  }
}
export function reviewedWorks(
  actor: CompetitionActor,
  org: string,
  edition: string,
  page: number,
  filter: string,
  registrationId: string | null = null,
) {
  return admissionOperation(() =>
    manage(actor, org, async (tx) => {
      const [{ items }] = await tx.$queryRaw<
        { items: unknown }[]
      >`SELECT public.admission_works(${org},${edition},${page},${filter},${registrationId}) AS items`;
      return workReviewsSchema.parse(items);
    }),
  );
}
export async function editionRegistrations(
  actor: CompetitionActor,
  org: string,
  edition: string,
  page: number,
) {
  return admissionOperation(() =>
    manage(actor, org, async (tx) => {
      const [{ items }] = await tx.$queryRaw<
        { items: unknown }[]
      >`SELECT admission_registrations(${org},${edition},${page}) AS items`;
      return z
        .object({
          total: z.number(),
          items: z.array(
            z.object({
              id: z.string(),
              createdAt: z.string(),
              works: z.number(),
            }),
          ),
        })
        .parse(items);
    }),
  );
}
export async function decideWork(
  actor: CompetitionActor,
  org: string,
  edition: string,
  input: unknown,
) {
  const data = admissionDecisionSchema.parse(input);
  return admissionOperation(() =>
    manage(actor, org, async (tx) => {
      const [{ id }] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT public.admission_decide(${org},${edition},${data.entryId},${data.token},${data.decisionVersion},${data.state},${data.reason ?? null}) AS id`;
      return { id };
    }),
  );
}
export async function participantWorkStates(
  actor: { id: string; emailVerified: boolean },
  registrationId: string,
) {
  if (!actor.emailVerified) throw new AccessError(403);
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    const [{ items }] = await tx.$queryRaw<
      { items: unknown }[]
    >`SELECT admission_owner_states(${registrationId}) AS items`;
    return z.array(admissionOwnerStateSchema).parse(items);
  });
}
export async function reviewPreview(
  actor: CompetitionActor,
  org: string,
  edition: string,
  revision: string,
) {
  return admissionOperation(() =>
    manage(actor, org, async (tx) => {
      const [{ key }] = await tx.$queryRaw<
        { key: string }[]
      >`SELECT public.admission_preview(${org},${edition},${revision}) AS key`;
      if (key !== mediaKey(org, revision, 'preview'))
        throw new AccessError(404);
      return readMedia(key);
    }),
  );
}
export async function participantNotices(
  actor: { id: string; emailVerified: boolean },
  registration: string | null = null,
  page = 0,
) {
  z.number().int().min(0).max(100000).parse(page);
  if (!actor.emailVerified) throw new AccessError(403);
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    const [{ items }] = await tx.$queryRaw<
      { items: unknown }[]
    >`SELECT public.admission_inbox(${registration},${page}) AS items`;
    return z.array(admissionNoticeSchema).parse(items);
  });
}
export async function notificationSettings(
  actor: { id: string; emailVerified: boolean },
  input?: unknown,
) {
  if (!actor.emailVerified) throw new AccessError(403);
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    if (input !== undefined) {
      const data = z
        .union([
          z.object({ enabled: z.boolean() }).strict(),
          z.object({ readId: z.string().min(1) }).strict(),
        ])
        .parse(input);
      if ('enabled' in data)
        await tx.$executeRaw`INSERT INTO public.admission_email_preference("userId",enabled) VALUES(${actor.id},${data.enabled}) ON CONFLICT("userId") DO UPDATE SET enabled=EXCLUDED.enabled`;
      else
        await tx.$executeRaw`UPDATE public.admission_notification SET "readAt"=coalesce("readAt",clock_timestamp()) WHERE id=${data.readId} AND "recipientUserId"=${actor.id}`;
    }
    const rows = await tx.$queryRaw<
      { enabled: boolean }[]
    >`SELECT enabled FROM public.admission_email_preference WHERE "userId"=${actor.id}`;
    return { enabled: rows[0]?.enabled ?? true };
  });
}

export async function notificationFeed(
  actor: { id: string; emailVerified: boolean },
  registration: string | null,
  page: number,
  expectedRevision?: string,
) {
  if (!actor.emailVerified) throw new AccessError(403);
  z.number().int().min(0).max(100000).parse(page);
  if (expectedRevision !== undefined)
    z.string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(expectedRevision);
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    // Deduplication, counts, current states and pagination share one SQL snapshot.
    const [{ feed }] = await tx.$queryRaw<{ feed: unknown }[]>`
      WITH revision AS MATERIALIZED (
        SELECT encode(sha256(convert_to(coalesce(string_agg(id,'|' ORDER BY id),''),'UTF8')),'hex') AS token
        FROM public.admission_notification WHERE "recipientUserId"=${actor.id}
      )
      SELECT public.admission_current_notifications(${registration},
        CASE WHEN ${page}>0 AND ${expectedRevision ?? null}::text IS NOT NULL AND revision.token<>${expectedRevision ?? null} THEN 0 ELSE ${page} END
      )||jsonb_build_object('revision',revision.token) AS feed FROM revision`;
    return admissionFeedSchema.parse(feed);
  });
}

export async function notificationSummary(actor: {
  id: string;
  emailVerified: boolean;
}) {
  if (!actor.emailVerified) return { unread: 0 };
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    const [result] = await tx.$queryRaw<
      { unread: number }[]
    >`SELECT (public.admission_current_notifications(NULL,0)->>'unread')::integer AS unread`;
    return z.object({ unread: z.number().int().min(0) }).parse(result);
  });
}

export async function notificationThumbnail(
  actor: { id: string; emailVerified: boolean },
  id: string,
) {
  if (!actor.emailVerified) throw new AccessError(403);
  z.uuid().parse(id);
  return database().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
    const [{ asset }] = await tx.$queryRaw<
      { asset: unknown }[]
    >`SELECT public.admission_notice_thumbnail(${id}) AS asset`;
    const parsed = z
      .object({
        organizationId: z.uuid(),
        revisionId: z.uuid(),
        previewKey: z.string(),
      })
      .safeParse(asset);
    if (
      !parsed.success ||
      parsed.data.previewKey !==
        mediaKey(parsed.data.organizationId, parsed.data.revisionId, 'preview')
    )
      throw new AccessError(404);
    return readMedia(parsed.data.previewKey);
  });
}
