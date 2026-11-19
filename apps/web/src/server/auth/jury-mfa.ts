import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { database } from '../database';

const candidateSchema = z
  .object({
    userId: z.string(),
    factorId: z.string(),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const verificationPaths = [
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
];
// Request-local context only: no secret, token or candidate comes from the body.
export const observeJuryMfa = createAuthMiddleware(async (ctx) => {
  if (
    !verificationPaths.includes(ctx.path ?? '') ||
    ctx.body?.disableSession === true
  )
    return;
  try {
    const active = await getSessionFromCtx(ctx);
    let userId = active?.user.id;
    if (!userId) {
      // Match the installed Better Auth two-factor plugin's signed challenge.
      const cookie = ctx.context.createAuthCookie('two_factor');
      const signed = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
      if (signed)
        userId = (
          await ctx.context.internalAdapter.findVerificationValue(signed)
        )?.value;
    }
    if (!userId) return;
    const factor = await database().twoFactor.findFirst({
      where: { userId },
      select: { id: true, secret: true },
    });
    if (!factor) return;
    return {
      context: {
        context: {
          juryMfaCandidate: {
            userId,
            factorId: factor.id,
            digest: createHash('sha256')
              .update(factor.secret, 'utf8')
              .digest('hex'),
          },
        },
      },
    };
  } catch {
    /* No attestation if observation failed; ordinary auth is unchanged. */
  }
});

// Never infer MFA from sign-in/email, trust-device, a client flag or enrollment
// setup. Only a successful TOTP/backup verification can attest this session.
export const recordJuryMfa = createAuthMiddleware(async (ctx) => {
  const method =
    ctx.path === '/two-factor/verify-totp'
      ? 'totp'
      : ctx.path === '/two-factor/verify-backup-code'
        ? 'backup'
        : null;
  if (!method || ctx.body?.disableSession === true) return;
  const returned = z
    .object({ token: z.string() })
    .safeParse(ctx.context.returned);
  const authenticated = ctx.context.newSession ?? ctx.context.session;
  const candidate = z
    .object({ juryMfaCandidate: candidateSchema })
    .safeParse(ctx.context);
  if (
    !returned.success ||
    !authenticated ||
    !candidate.success ||
    candidate.data.juryMfaCandidate.userId !== authenticated.user.id ||
    (authenticated.session.token !== returned.data.token &&
      !ctx.context.newSession)
  )
    return;
  try {
    await database().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id',${authenticated.user.id},true)`;
      const observed = candidate.data.juryMfaCandidate;
      await tx.$queryRaw`SELECT public.jury_record_session_mfa(${authenticated.session.id},${method},${observed.factorId},${observed.digest})::text`;
    });
  } catch {
    // Normal authentication remains available; jury access fails closed without
    // an attestation. Do not expose DB errors, user/session IDs or factor data.
    console.warn(JSON.stringify({ event: 'jury.mfa_proof_unavailable' }));
  }
});
