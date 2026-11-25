import { database } from '../database';
import { juryOperation } from './preparation';
import type { JurySession } from './access';
import { juryAssignmentsSchema } from '../../lib/jury-area';

export async function juryAssignments(actor: JurySession) {
  return juryOperation(() =>
    database().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${actor.id},true)`;
      const [row] = await tx.$queryRaw<
        { items: unknown }[]
      >`SELECT public.jury_assignments(${actor.sessionId}) AS items`;
      return juryAssignmentsSchema.parse(row.items);
    }),
  );
}
