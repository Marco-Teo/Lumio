import type { z } from 'zod';
import type { admissionFeedSchema } from './admissions';

type Feed = z.infer<typeof admissionFeedSchema>;
export type NoticeSelection = { id: string; entryId: string };

// Follow the existing owner-scoped pagination; never fetch historical or foreign rows.
export async function locateCurrentNotice(
  selection: NoticeSelection,
  fetchPage: (page: number, revision?: string) => Promise<Feed>,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const first = await fetchPage(0);
    let feed = first;
    for (
      let page = 0;
      page <= Math.min(100000, Math.ceil(first.total / 20));
      page++
    ) {
      if (page > 0) feed = await fetchPage(page, first.revision);
      if (feed.page !== page || feed.revision !== first.revision) break;
      const selected = feed.items.find(
        (n) => n.id === selection.id || n.entryId === selection.entryId,
      );
      if (selected)
        return {
          feed,
          selectedId: selected.id,
          replaced: selected.id !== selection.id,
        };
      if ((page + 1) * 20 >= feed.total)
        return { feed: first, selectedId: null, replaced: false };
    }
  }
  throw new Error(
    'Le notifiche sono cambiate durante la ricerca. Riapri la voce dalla campanella.',
  );
}
