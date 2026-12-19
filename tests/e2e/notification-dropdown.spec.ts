import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { juryAccessFixture } from '../fixtures/jury-access';
import {
  decideWork,
  reviewedWorks,
} from '../../apps/web/src/server/admissions';
import { admissionFeedSchema } from '../../apps/web/src/lib/admissions';

test('notification dropdown keeps read outcomes, finds later pages and follows superseded decisions securely', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120000);
  const fixture = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async ({
      owner,
      org,
      editionId,
      registrationId,
      participantCookie,
      admin,
    }) => {
      await context.addCookies(
        participantCookie!.split('; ').map((pair) => {
          const at = pair.indexOf('=');
          return {
            name: pair.slice(0, at),
            value: pair.slice(at + 1),
            url: 'http://127.0.0.1:3100',
          };
        }),
      );
      const decide = async (entryId: string) => {
        for (let page = 0; ; page++) {
          const works = await reviewedWorks(admin, org, editionId, page, 'all');
          const work = works.items.find((w) => w.id === entryId);
          if (work)
            return decideWork(admin, org, editionId, {
              entryId,
              token: work.token,
              decisionVersion: work.decisionVersion,
              state: 'rejected',
              reason: 'Motivazione corrente di prova',
            });
          if ((page + 1) * 20 >= works.total)
            throw new Error('Synthetic work missing');
        }
      };
      const existing = (await reviewedWorks(admin, org, editionId, 0, 'all'))
        .items[0];
      const oldest = await decide(existing.id);
      const added = await owner.entry.createManyAndReturn({
        data: Array.from({ length: 22 }, (_, i) => ({
          organizationId: org,
          registrationId,
          sectionCode: 'S',
          title: `Notifica di prova ${i}`,
        })),
      });
      for (const work of added) await decide(work.id);
      const getFeed = async (number = 0) =>
        admissionFeedSchema.parse(
          await (
            await context.request.get(
              `/api/account/notifications?page=${number}`,
            )
          ).json(),
        );
      const initial = await getFeed();
      await page.goto('/account');
      const bell = page.getByRole('button', {
        name: `Notifiche, ${initial.unread} non lette`,
        exact: true,
      });
      const dropdown = page.getByRole('region', {
        name: 'Ultime notifiche',
        exact: true,
      });
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await bell.focus();
        await page.keyboard.press('Enter');
        await expect(dropdown).toBeVisible();
        await expect(dropdown).toBeFocused();
        await expect(dropdown.locator('li')).toHaveCount(3);
        expect(await dropdown.locator('li a').allTextContents()).toEqual(
          initial.items.slice(0, 3).map((n) => n.title),
        );
        const bounds = await dropdown.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.keyboard.press('Tab');
        await expect(dropdown.locator('li a').first()).toBeFocused();
        await page.screenshot({
          path: testInfo.outputPath(`dropdown-${width}.png`),
        });
        await page.keyboard.press('Escape');
        await expect(dropdown).not.toBeVisible();
        await expect(bell).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(dropdown).toBeFocused();
        const account = page
          .getByRole('banner')
          .getByRole('link', { name: 'Account', exact: true });
        await account.focus();
        await expect(dropdown).not.toBeVisible();
        await expect(account).toBeFocused();
      }
      await bell.click();
      await page.setViewportSize({ width: 320, height: 900 });
      await expect(dropdown).toBeVisible();
      await expect
        .poll(async () => (await dropdown.boundingBox())!.x)
        .toBeGreaterThanOrEqual(0);
      await bell.click();
      await expect(dropdown).not.toBeVisible();
      await bell.click();
      const titles = await dropdown.locator('li a').allTextContents();
      await dropdown
        .getByRole('button', { name: 'Segna come letta' })
        .first()
        .click();
      await expect(
        page.getByRole('button', {
          name: `Notifiche, ${initial.unread - 1} non lette`,
          exact: true,
        }),
      ).toBeVisible();
      expect(await dropdown.locator('li a').allTextContents()).toEqual(titles);
      await expect(dropdown.locator('li a').first()).toBeFocused();
      await expect(dropdown.locator('li').first()).toContainText('Letta');
      await dropdown.locator('li a').first().click();
      await expect(dropdown).not.toBeVisible();
      await expect(page.locator('.notice-selected')).toHaveAttribute(
        'id',
        `notice-${initial.items[0].id}`,
      );
      const unreadBefore = (await getFeed()).unread;
      await page.goto(`/account#notice=${oldest.id}&entry=${existing.id}`);
      const selected = page.locator(`#notice-${oldest.id}`);
      await expect(selected).toHaveClass(/notice-selected/);
      await expect(selected).toBeFocused();
      await expect(page.getByText('Pagina 2', { exact: true })).toBeVisible();
      await expect(selected.getByRole('img')).toBeVisible();
      expect((await getFeed()).unread).toBe(unreadBefore);
      await expect(
        selected.getByRole('link', { name: 'Apri la tua iscrizione' }),
      ).toHaveAttribute(
        'href',
        `/registrations/${registrationId}#entry-${existing.id}`,
      );
      await selected.getByRole('button', { name: 'Segna come letta' }).click();
      await expect(selected).toBeVisible();
      await expect(
        selected.getByRole('button', { name: 'Segna come letta' }),
      ).toHaveCount(0);
      const updated = await decide(existing.id);
      await page.reload();
      await expect(page.locator('.notice-selected')).toHaveAttribute(
        'id',
        `notice-${updated.id}`,
      );
      await expect(
        page.getByText(/Quella decisione.*sostituita/),
      ).toBeVisible();
      await expect(page.locator(`#notice-${oldest.id}`)).toHaveCount(0);
      expect((await getFeed()).items[0].readAt).toBeNull();
      await page.getByRole('button', { name: /^Notifiche,/ }).click();
      const latestImage = dropdown.getByRole('img').first();
      await expect(latestImage).toBeVisible();
      await expect(latestImage).toHaveAttribute(
        'src',
        `/api/account/notifications/${updated.id}/thumbnail`,
      );
      await expect
        .poll(() =>
          latestImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBeGreaterThan(0);
      await page.keyboard.press('Escape');
      await page.goto(`/account#notice=${randomUUID()}&entry=${randomUUID()}`);
      await expect(
        page.getByText(
          'La notifica richiesta non è disponibile nel tuo elenco corrente.',
        ),
      ).toBeVisible();
      await expect(page.locator('.notice-selected')).toHaveCount(0);
      const currentCount = (await getFeed()).unread;
      await page
        .getByRole('button', {
          name: `Notifiche, ${currentCount} non lette`,
          exact: true,
        })
        .click();
      await expect(dropdown).toBeVisible();
      const outside = (await dropdown.boundingBox())!;
      await page.mouse.click(Math.max(1, outside.x - 5), outside.y + 20);
      await expect(dropdown).not.toBeVisible();
      await page.getByRole('button', { name: /^Notifiche,/ }).click();
      await dropdown.getByRole('link', { name: 'Vedi tutte' }).click();
      await expect(page).toHaveURL(/\/account#notifications$/);
    },
  });
  await fixture.cleanup();
});

test('whole notification cards support mouse, keyboard and touch while read buttons never navigate', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120000);
  const touchContext = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const touchPage = await touchContext.newPage();
  try {
    const fixture = await juryAccessFixture({
      processImages: false,
      participantSession: true,
      beforeFreeze: async ({
        org,
        editionId,
        registrationId,
        participantCookie,
        admin,
      }) => {
        await context.addCookies(
          participantCookie!.split('; ').map((pair) => {
            const at = pair.indexOf('=');
            return {
              name: pair.slice(0, at),
              value: pair.slice(at + 1),
              url: 'http://127.0.0.1:3100',
            };
          }),
        );
        await touchContext.addCookies(await context.cookies());
        const decide = async (entryId: string) => {
          const work = (
            await reviewedWorks(admin, org, editionId, 0, 'all')
          ).items.find((w) => w.id === entryId)!;
          return decideWork(admin, org, editionId, {
            entryId,
            token: work.token,
            decisionVersion: work.decisionVersion,
            state: 'rejected',
            reason: 'Motivo di prova per scheda cliccabile',
          });
        };
        const works = (await reviewedWorks(admin, org, editionId, 0, 'all'))
          .items;
        for (const [view, touch] of [
          [page, false],
          [touchPage, true],
        ] as const) {
          const other = await decide(works[1].id),
            target = await decide(works[0].id);
          await view.goto('/account');
          const bell = view.getByRole('button', { name: /^Notifiche,/ });
          const dropdown = view.getByRole('region', {
            name: 'Ultime notifiche',
            exact: true,
          });
          await bell.click();
          const latest = dropdown.locator(`#latest-notice-${target.id}`);
          const read = latest.getByRole('button', { name: 'Segna come letta' });
          if (touch) await read.tap();
          else await read.click();
          await expect(view).toHaveURL('/account');
          await expect(dropdown).toBeVisible();
          await expect(read).toHaveCount(0);
          await expect(latest).toBeVisible();
          await view.keyboard.press('Escape');
          const otherCard = view.locator(`#notice-${other.id}`);
          const otherRead = otherCard.getByRole('button', {
            name: 'Segna come letta',
          });
          if (touch) await otherRead.tap();
          else await otherRead.click();
          await expect(otherRead).toHaveCount(0);
          await expect(view).toHaveURL('/account');
          for (const surface of [
            'image',
            'text',
            'space',
            ...(touch ? [] : ['keyboard']),
          ]) {
            await view.goto('/account');
            await bell.click();
            const card = dropdown.locator(`#latest-notice-${target.id}`);
            await expect(card.getByRole('img')).toBeVisible();
            await expect(card.locator('a a, a button, button a')).toHaveCount(
              0,
            );
            const activate = async (where: 'dropdown' | 'list') => {
              const current =
                where === 'dropdown'
                  ? card
                  : view.locator(`#notice-${target.id}`);
              const link = current.locator('.notice-card-link');
              if (surface === 'keyboard') {
                await link.focus();
                await view.keyboard.press('Enter');
                return;
              }
              await current.scrollIntoViewIfNeeded();
              const element =
                surface === 'image'
                  ? current.getByRole('img')
                  : surface === 'text'
                    ? current.locator('p').first()
                    : current;
              const bounds = (await element.boundingBox())!;
              const x =
                surface === 'space'
                  ? bounds.x + bounds.width - 5
                  : bounds.x + bounds.width / 2;
              const y =
                surface === 'space'
                  ? bounds.y + 5
                  : bounds.y + bounds.height / 2;
              if (touch) await view.touchscreen.tap(x, y);
              else await view.mouse.click(x, y);
            };
            await activate('dropdown');
            await expect(view).toHaveURL(
              `/account#notice=${target.id}&entry=${works[0].id}`,
            );
            const notice = view.locator(`#notice-${target.id}`);
            await expect(notice).toHaveClass(/notice-selected/);
            await expect(notice.locator('a a, a button, button a')).toHaveCount(
              0,
            );
            await expect(notice.getByRole('img')).toBeVisible();
            await activate('list');
            await expect(view).toHaveURL(
              `/registrations/${registrationId}#entry-${works[0].id}`,
            );
            const work = view.locator(`#entry-${works[0].id}`);
            await expect(work).toBeVisible();
            await expect(work).toBeFocused();
            const bounds = (await work.boundingBox())!;
            expect(bounds.y).toBeGreaterThanOrEqual(0);
            expect(bounds.y).toBeLessThan(200);
          }
        }
      },
    });
    await fixture.cleanup();
  } finally {
    await touchContext.close();
  }
});
