import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type { admissionFeedSchema } from './admissions';
import { locateCurrentNotice } from './notification-navigation';

type Feed = z.infer<typeof admissionFeedSchema>;
const revision = 'a'.repeat(64);
const item = (id: string, entryId = id): Feed['items'][number] => ({
  id,
  entryId,
  registrationId: 'registration',
  readAt: null,
  createdAt: '2026-11-26T12:00:00Z',
  state: 'rejected',
  reason: 'Motivo',
  title: id,
  contestName: 'Concorso',
  editionName: 'Edizione',
  superseded: false,
  currentState: 'rejected',
  needsReview: false,
  available: true,
  thumbnailAvailable: false,
});
const feed = (
  page: number,
  items: Feed['items'],
  total = items.length,
): Feed => ({
  page,
  items,
  total,
  unread: total,
  revision,
  states: [],
  enabled: true,
});
describe('authorized notification page navigation', () => {
  it('uses paginated owner-scoped results and preserves the revision when locating a later page', async () => {
    const get = vi.fn(async (page: number) =>
      page === 0
        ? feed(
            0,
            Array.from({ length: 20 }, (_, i) => item(`other-${i}`)),
            21,
          )
        : feed(1, [item('selected')], 21),
    );
    const result = await locateCurrentNotice(
      { id: 'selected', entryId: 'selected' },
      get,
    );
    expect(result.feed.page).toBe(1);
    expect(result.selectedId).toBe('selected');
    expect(result.replaced).toBe(false);
    expect(get.mock.calls).toHaveLength(2);
    expect(get).toHaveBeenLastCalledWith(1, revision);
  });
  it('finds the current outcome of a replaced decision without resurrecting history', async () => {
    const result = await locateCurrentNotice(
      { id: 'old', entryId: 'work' },
      async () => feed(0, [item('new', 'work')]),
    );
    expect(result.selectedId).toBe('new');
    expect(result.replaced).toBe(true);
  });
  it('does not expose a notification absent from the authorized feed', async () => {
    const result = await locateCurrentNotice(
      { id: 'foreign', entryId: 'foreign' },
      async () => feed(0, [item('own')]),
    );
    expect(result.selectedId).toBeNull();
  });
  it('restarts after a concurrent feed reset rather than mixing page revisions', async () => {
    const first = feed(0, [item('other')], 21);
    const changed = {
      ...feed(0, [item('selected')]),
      revision: 'b'.repeat(64),
    };
    const get = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(changed)
      .mockResolvedValueOnce(changed);
    const result = await locateCurrentNotice(
      { id: 'selected', entryId: 'selected' },
      get,
    );
    expect(result.feed.revision).toBe(changed.revision);
    expect(get).toHaveBeenCalledTimes(3);
  });
  it('bounds retries when the feed keeps changing and propagates authorization failures', async () => {
    const get = vi.fn(async (page: number) =>
      feed(0, [item('other')], page === 0 ? 21 : 22),
    );
    await expect(
      locateCurrentNotice({ id: 'missing', entryId: 'missing' }, get),
    ).rejects.toThrow('notifiche sono cambiate');
    expect(get).toHaveBeenCalledTimes(4);
    await expect(
      locateCurrentNotice({ id: 'missing', entryId: 'missing' }, async () => {
        throw new Error('Access denied');
      }),
    ).rejects.toThrow('Access denied');
  });
});
