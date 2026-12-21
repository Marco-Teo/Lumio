import '../../scripts/testing/preflight';
import { Client } from 'pg';
import { juryAccessFixture } from './jury-access';
import { releaseJuryImages } from '../../apps/web/src/server/jury/access';

export async function juryVotingFixture({
  activate = true,
  photosPerWork = 2,
} = {}) {
  const f = await juryAccessFixture({ photosPerWork });
  const cleanup = async () => {
    for (const table of [
      'jury_vote_event',
      'jury_vote_command',
      'jury_vote',
      'jury_voting_rules',
    ])
      await f.owner.$executeRawUnsafe(
        `DELETE FROM public.${table} WHERE "organizationId"=$1`,
        f.org,
      );
    await f.cleanup();
  };
  try {
    const work = await f.owner.juryReleaseWork.findFirstOrThrow({
      where: { releaseId: f.frozen.id, sectionCode: 'S' },
    });
    const target = {
      editionId: f.edition.id,
      sectionCode: 'S',
      workCode: work.anonymousCode,
    };
    await releaseJuryImages(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
    });
    if (activate) {
      const client = new Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.organization_id',$2,true)",
          [f.admin.id, f.org],
        );
        const { rows } = await client.query<{ id: string }>(
          "SELECT public.jury_voting_confirm($1,$2,1,$3,'score-1-5-v1') AS id",
          [f.org, f.edition.id, f.admin.sessionId],
        );
        await client.query(
          'SELECT public.jury_voting_activate($1,$2,1,$3,$4)',
          [f.org, f.edition.id, f.admin.sessionId, rows[0].id],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        await client.end();
      }
    }
    return {
      ...f,
      target,
      path: `/api/jury/editions/${f.edition.id}/sections/S/works/${work.anonymousCode}/vote`,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
