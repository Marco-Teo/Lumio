import { test, expect, type BrowserContext } from '@playwright/test';
import { juryAccessFixture } from '../fixtures/jury-access';
import {
  reviewedWorks,
  decideWork,
} from '../../apps/web/src/server/admissions';
async function cookies(context: BrowserContext, cookie: string) {
  await context.addCookies(
    cookie.split('; ').map((pair) => {
      const at = pair.indexOf('=');
      return {
        name: pair.slice(0, at),
        value: pair.slice(at + 1),
        url: 'http://127.0.0.1:3100',
      };
    }),
  );
}

test('review refresh preserves other work drafts, rejects obsolete drafts and updates the release checklist', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  let url = '';
  const fixture = await juryAccessFixture({
    beforeFreeze: async ({ owner, org, editionId, admin }) => {
      await cookies(context, admin.cookie);
      url = `/organizations/${org}/editions/${editionId}/works`;
      await page.goto(url);
      const cards = page.locator('article').filter({
        has: page.getByRole('heading', {
          name: 'Identifying private title',
          exact: true,
        }),
      });
      await expect(cards).toHaveCount(2);
      const first = cards.nth(0),
        second = cards.nth(1);
      await second
        .getByRole('combobox', { name: 'Esito', exact: true })
        .selectOption('rejected');
      await second
        .getByRole('textbox', { name: /Motivazione/ })
        .fill('Draft to preserve');
      await first.getByRole('button', { name: 'Salva decisione' }).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'Decisione salvata' }),
      ).toBeVisible();
      await expect(
        second.getByRole('textbox', { name: /Motivazione/ }),
      ).toHaveValue('Draft to preserve');
      const work = (await reviewedWorks(admin, org, editionId, 0, 'all'))
        .items[1];
      await owner.photo.updateMany({
        where: { entryId: work.id },
        data: { title: 'Changed while editing' },
      });
      await page
        .getByRole('button', { name: 'Aggiorna dati dal server' })
        .click();
      await expect(second.getByRole('alert')).toContainText(
        'cambiati sul server',
      );
      await expect(
        second.getByRole('textbox', { name: /Motivazione/ }),
      ).toHaveValue('Draft to preserve');
      await expect(
        second.getByRole('button', { name: 'Salva decisione' }),
      ).toBeDisabled();
      await second
        .getByRole('button', { name: 'Scarta la modifica locale e riesamina' })
        .click();
      await second
        .getByRole('combobox', { name: 'Esito', exact: true })
        .selectOption('rejected');
      await second
        .getByRole('textbox', { name: /Motivazione/ })
        .fill('Reviewed current contents');
      await second.getByRole('button', { name: 'Salva decisione' }).click();
      await page
        .getByRole('dialog', { name: 'Conferma rifiuto' })
        .getByRole('button', { name: 'Conferma rifiuto', exact: true })
        .click();
      await expect(
        second.getByText('Motivazione: Reviewed current contents', {
          exact: true,
        }),
      ).toBeVisible();
    },
  });
  try {
    await page.goto(url);
    const checklist = page.getByRole('region', { name: 'Checklist operativa' });
    await expect(
      checklist.getByRole('listitem').filter({ hasText: 'Rilascio immagini' }),
    ).toContainText('da completare');
    page.once('dialog', (dialog) => dialog.accept());
    await page
      .getByRole('button', { name: 'Rilascia immagini alla giuria' })
      .click();
    await expect(
      checklist.getByRole('listitem').filter({ hasText: 'Rilascio immagini' }),
    ).toContainText('completato');
  } finally {
    await fixture.cleanup();
  }
});

test('a delayed notification page cannot restore a superseded email preference', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const fixture = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async ({
      owner,
      org,
      editionId,
      registrationId,
      admin,
      participantCookie,
    }) => {
      for (let version = 0; version < 21; version++) {
        const created = await owner.entry.create({
          data: {
            organizationId: org,
            registrationId,
            sectionCode: 'S',
            title: `Synthetic notice ${version}`,
          },
        });
        let work:
          | Awaited<ReturnType<typeof reviewedWorks>>['items'][number]
          | undefined;
        for (let index = 0; !work; index++)
          work = (
            await reviewedWorks(admin, org, editionId, index, 'all')
          ).items.find((w) => w.id === created.id);
        await decideWork(admin, org, editionId, {
          entryId: work.id,
          token: work.token,
          decisionVersion: work.decisionVersion,
          state: 'rejected',
          reason: 'Synthetic review',
        });
      }
      await cookies(context, participantCookie!);
      await page.goto('/account');
      const notices = page.getByRole('region', { name: 'Esiti delle opere' });
      await expect(
        notices.getByRole('button', { name: 'Notifiche successive' }),
      ).toBeEnabled();
      let release = () => {},
        captured = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<void>((resolve) => {
        captured = resolve;
      });
      let first = true;
      await page.route(
        '**/api/account/notifications?page=1*',
        async (route) => {
          if (first) {
            first = false;
            const response = await route.fetch();
            captured();
            await gate;
            await route.fulfill({ response }).catch(() => {}); // An obsolete browser request may already have been cancelled.
          } else await route.continue();
        },
      );
      try {
        await notices
          .getByRole('button', { name: 'Notifiche successive' })
          .click();
        await ready;
        const preference = notices.getByRole('checkbox', {
          name: /Ricevi email riepilogative/,
        });
        await preference.uncheck();
        await expect(preference).toBeEnabled();
        await expect(preference).not.toBeChecked();
        release();
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        await expect(preference).not.toBeChecked();
      } finally {
        release();
        await page.unroute('**/api/account/notifications?page=1*');
      }
      const changed = (await reviewedWorks(admin, org, editionId, 0, 'all'))
        .items[0];
      await decideWork(admin, org, editionId, {
        entryId: changed.id,
        token: changed.token,
        decisionVersion: changed.decisionVersion,
        state: 'rejected',
        reason: 'Synthetic pagination refresh',
      });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(
        notices.getByText('Pagina 1', { exact: true }),
      ).toBeVisible();
      await expect(notices.getByRole('status')).toContainText(
        'Nuovi aggiornamenti',
      );
      await expect(notices.locator('.admission-notice').first()).toContainText(
        changed.title,
      );
    },
  });
  await fixture.cleanup();
});
