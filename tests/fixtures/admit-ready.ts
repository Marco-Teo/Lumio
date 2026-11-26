import {
  decideWork,
  reviewedWorks,
} from '../../apps/web/src/server/admissions';
import type { CompetitionActor } from '../../apps/web/src/server/competitions';
import type { PrismaClient } from '@lumio/database';
export async function cleanupAdmissions(owner: PrismaClient, org: string) {
  await owner.$executeRaw`DELETE FROM outbox_event WHERE "organizationId"=${org} AND type='admission.digest'`;
  for (const table of [
    'admission_email_batch',
    'admission_notification',
    'work_decision',
    'work_review_generation',
  ])
    await owner.$executeRawUnsafe(
      `DELETE FROM ${table} WHERE "organizationId"=$1`,
      org,
    );
}
// Existing jury tests continue to exercise the real admission gate for new freezes.
export async function admitReady(
  actor: CompetitionActor,
  org: string,
  edition: string,
) {
  for (let page = 0; ; page++) {
    const data = await reviewedWorks(actor, org, edition, page, 'all');
    for (const work of data.items)
      if (work.technicalReady && !work.frozen && work.state !== 'admitted')
        await decideWork(actor, org, edition, {
          entryId: work.id,
          token: work.token,
          decisionVersion: work.decisionVersion,
          state: 'admitted',
        });
    if ((page + 1) * 20 >= data.total) break;
  }
}
