import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { juryVotingFixture } from '../fixtures/jury-voting';
import {
  juryVoteCurrentResponseSchema,
  juryVoteReceiptResponseSchema,
} from '../../apps/web/src/lib/jury-voting';

test('real private voting HTTP endpoint persists a portfolio vote, replays a lost receipt and requires current access', async ({
  request,
}) => {
  const f = await juryVotingFixture();
  const headers = { Cookie: f.verifiedCookie, Origin: 'http://127.0.0.1:3100' };
  try {
    const first = await request.get(f.path, { headers });
    expect(first.status()).toBe(200);
    expect(first.headers()['cache-control']).toContain('private, no-store');
    const v = juryVoteCurrentResponseSchema.parse(
      await first.json(),
    ).evaluation;
    const input = {
      rulesId: v.rulesId,
      grantToken: v.grantToken,
      expectedVersion: 0,
      commandId: randomUUID(),
      decision: { state: 'scored', score: 4 },
    };
    const saved = await request.post(f.path, { headers, data: input });
    expect(saved.status()).toBe(200);
    const receipt = juryVoteReceiptResponseSchema.parse(await saved.json());
    const recovered = juryVoteCurrentResponseSchema.parse(
      await (await request.get(f.path, { headers })).json(),
    ).evaluation;
    expect(recovered.score).toBe(4);
    expect(recovered.version).toBe(1);
    const modified = await request.post(f.path, {
      headers,
      data: {
        ...input,
        commandId: randomUUID(),
        expectedVersion: 1,
        decision: { state: 'abstained' },
      },
    });
    expect(modified.status()).toBe(200);
    const retry = await request.post(f.path, { headers, data: input });
    expect(retry.status()).toBe(200);
    expect(await retry.json()).toEqual(receipt);
    const now = juryVoteCurrentResponseSchema.parse(
      await (await request.get(f.path, { headers })).json(),
    ).evaluation;
    expect(now.state).toBe('abstained');
    expect(now.version).toBe(2);
    const retired = await request.post(f.path, {
      headers,
      data: {
        ...input,
        commandId: randomUUID(),
        expectedVersion: 2,
        decision: { state: 'unrated' },
      },
    });
    expect(retired.status()).toBe(200);
    expect((await request.head(f.path, { headers })).status()).toBe(200);
    expect(
      (
        await request.post(f.path, {
          headers: { ...headers, Origin: 'https://foreign.invalid' },
          data: input,
        })
      ).status(),
    ).toBe(403);
    expect((await request.get(f.path)).status()).toBe(401);
    expect(
      await f.owner.juryVote.count({ where: { organizationId: f.org } }),
    ).toBe(1);
  } finally {
    await f.cleanup();
  }
});
