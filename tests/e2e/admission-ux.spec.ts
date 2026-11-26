import { test, expect, type BrowserContext } from '@playwright/test';
import { juryAccessFixture } from '../fixtures/jury-access';
import {
  decideWork,
  reviewedWorks,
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
test('private preview, rejection confirmation, current notifications and participant states remain accessible and coherent', async ({
  page,
  context,
  browser,
}, testInfo) => {
  test.setTimeout(120000);
  const participantContext = await browser.newContext(),
    participant = await participantContext.newPage();
  let posts = 0;
  const decisionPayloads: unknown[] = [];
  try {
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
        await cookies(context, admin.cookie);
        await cookies(participantContext, participantCookie!);
        const base = `/api/v1/organizations/${org}/admissions/${editionId}`;
        page.on('request', (r) => {
          if (new URL(r.url()).pathname === base && r.method() === 'POST') {
            posts++;
            decisionPayloads.push(r.postDataJSON());
          }
        });
        await page.goto(`/organizations/${org}/editions/${editionId}/works`);
        const cards = page.locator('article').filter({
          has: page.getByRole('heading', {
            name: 'Identifying private title',
            exact: true,
          }),
        });
        const work = cards.first();
        await expect(cards).toHaveCount(2);
        await expect(
          work.getByRole('textbox', { name: /Motivazione/ }),
        ).toHaveCount(0);
        await expect(work.getByRole('img').first()).toBeVisible();
        const enlarge = work.getByRole('button', {
          name: 'Ingrandisci anteprima privata della fotografia 1',
        });
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          await enlarge.click();
          const viewer = page.getByRole('dialog', {
            name: 'Anteprima privata della fotografia 1',
          });
          await expect(viewer.getByRole('img')).toBeVisible();
          await expect(
            viewer.getByRole('button', { name: 'Chiudi anteprima' }),
          ).toBeFocused();
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          ).toBe(true);
          await viewer.screenshot({
            path: testInfo.outputPath(`preview-${width}.png`),
          });
          await page.keyboard.press('Escape');
          await expect(viewer).toHaveCount(0);
          await expect(enlarge).toBeFocused();
        }
        await work
          .getByRole('combobox', { name: 'Esito', exact: true })
          .selectOption('rejected');
        const reason = work.getByRole('textbox', { name: /Motivazione/ }),
          save = work.getByRole('button', { name: 'Salva decisione' });
        await reason.fill('   ');
        await save.click();
        await expect(reason).toHaveAttribute('aria-invalid', 'true');
        await expect(work.getByRole('alert')).toContainText(
          'Indica una motivazione',
        );
        await expect(reason).toBeFocused();
        expect(posts).toBe(0);
        expect(
          await work
            .getByRole('alert')
            .evaluate((e) => getComputedStyle(e).color),
        ).toBe('rgb(255, 181, 168)');
        await reason.fill('Non pertinente al tema');
        await work
          .getByRole('combobox', { name: 'Esito', exact: true })
          .selectOption('admitted');
        await expect(reason).toHaveCount(0);
        await work
          .getByRole('combobox', { name: 'Esito', exact: true })
          .selectOption('rejected');
        await expect(reason).toHaveValue('Non pertinente al tema');
        await save.click();
        const dialog = page.getByRole('dialog', { name: 'Conferma rifiuto' });
        await expect(dialog).toContainText('Identifying private title');
        await expect(dialog).toContainText('riceverà una notifica');
        await dialog.getByRole('button', { name: 'Annulla' }).click();
        await expect(save).toBeFocused();
        await expect(reason).toHaveValue('Non pertinente al tema');
        expect(posts).toBe(0);
        await save.click();
        await dialog
          .getByRole('button', { name: 'Conferma rifiuto', exact: true })
          .evaluate((element: HTMLButtonElement) => {
            element.click();
            element.click();
          });
        await expect(dialog).toHaveCount(0);
        await expect(
          work.getByText('Motivazione: Non pertinente al tema', {
            exact: true,
          }),
        ).toBeVisible();
        expect(posts).toBe(1);
        await participant.goto(`/registrations/${registrationId}`);
        await expect(
          participant
            .locator('.entry-admission')
            .filter({ hasText: 'Rifiutata' }),
        ).toHaveCount(1);
        await expect(
          participant
            .getByText('Verifica tecnica superata.', { exact: false })
            .first(),
        ).toBeVisible();
        await expect(
          participant.getByRole('button', { name: 'Notifiche, 1 non lette' }),
        ).toBeVisible();
        const notice = participant.locator('.admission-notice');
        await expect(notice).toHaveCount(1);
        await notice.scrollIntoViewIfNeeded();
        await expect(notice.getByRole('img')).toBeVisible();
        await expect
          .poll(() =>
            notice
              .getByRole('img')
              .evaluate((e: HTMLImageElement) => e.naturalWidth),
          )
          .toBeGreaterThan(0);
        await participant
          .getByRole('button', { name: 'Notifiche, 1 non lette' })
          .click();
        await participant
          .getByRole('region', { name: 'Ultime notifiche' })
          .getByRole('link', { name: 'Vedi tutte' })
          .click();
        await expect(participant).toHaveURL(/\/account#notifications$/);
        await participant
          .getByRole('button', { name: 'Segna come letta' })
          .click();
        await expect(
          participant.getByRole('button', { name: 'Notifiche, 0 non lette' }),
        ).toBeVisible();
        await work
          .getByRole('combobox', { name: 'Esito', exact: true })
          .selectOption('admitted');
        await save.click();
        await expect(work.getByText(/Sezione .*Ammessa/)).toBeVisible();
        expect(decisionPayloads.at(-1)).not.toHaveProperty('reason');
        await participant.evaluate(() =>
          window.dispatchEvent(new Event('focus')),
        );
        await expect(participant.locator('.admission-notice')).toHaveCount(1);
        await expect(participant.locator('.admission-notice h4')).toContainText(
          'Ammessa',
        );
        await expect(
          participant.getByRole('button', { name: 'Notifiche, 1 non lette' }),
        ).toBeVisible();
        await participant.goto(`/registrations/${registrationId}`);
        const current = (await reviewedWorks(admin, org, editionId, 0, 'all'))
          .items[0];
        await owner.photo.updateMany({
          where: { entryId: current.id },
          data: { title: 'Synthetic changed content' },
        });
        await participant.evaluate(() =>
          window.dispatchEvent(new Event('focus')),
        );
        await expect(
          participant
            .locator('.entry-admission')
            .filter({ hasText: 'Da riesaminare' }),
        ).toHaveCount(1);
        await expect(participant.locator('.admission-notice h4')).toContainText(
          'Da riesaminare',
        );
        await expect(participant.locator('.admission-notice')).toContainText(
          'Non è stata registrata una nuova decisione',
        );
        for (const width of [320, 390, 768, 1280]) {
          await participant.setViewportSize({ width, height: 900 });
          expect(
            await participant.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          ).toBe(true);
          await participant
            .getByRole('region', { name: 'Esiti delle opere' })
            .screenshot({ path: testInfo.outputPath(`notices-${width}.png`) });
          await expect(
            participant.getByRole('button', { name: 'Notifiche, 1 non lette' }),
          ).toBeVisible();
        }
        await page
          .getByRole('button', { name: 'Aggiorna dati dal server' })
          .click();
        await work
          .getByRole('button', {
            name: 'Scarta la modifica locale e riesamina',
          })
          .click();
        await work
          .getByRole('combobox', { name: 'Esito', exact: true })
          .selectOption('rejected');
        await reason.fill('Motivazione da conservare');
        await save.click();
        const refreshed = (
          await reviewedWorks(admin, org, editionId, 0, 'all')
        ).items.find((w) => w.id === current.id)!;
        await decideWork(admin, org, editionId, {
          entryId: refreshed.id,
          token: refreshed.token,
          decisionVersion: refreshed.decisionVersion,
          state: 'rejected',
          reason: 'Another synthetic administrator',
        });
        await dialog
          .getByRole('button', { name: 'Conferma rifiuto', exact: true })
          .click();
        await expect(dialog.getByRole('alert')).toContainText('cambiata');
        await expect(dialog).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(reason).toHaveValue('Motivazione da conservare');
      },
    });
    await fixture.cleanup();
  } finally {
    await participantContext.close();
  }
});

test('organizer photo cards expose all private previews without expansion at every layout size', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(90000);
  const fixture = await juryAccessFixture({
    processImages: false,
    photosPerWork: 3,
    beforeFreeze: async ({ org, editionId, admin }) => {
      await cookies(context, admin.cookie);
      await page.goto(`/organizations/${org}/editions/${editionId}/works`);
      const card = page.locator('article.panel').first();
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const previews = card.getByRole('button', {
          name: /Ingrandisci anteprima privata/,
        });
        await expect(previews).toHaveCount(3);
        for (const preview of await previews.all()) {
          await expect(preview.getByRole('img')).toBeVisible();
          const bounds = await preview.getByRole('img').boundingBox();
          expect(bounds!.height).toBeLessThanOrEqual(180);
        }
        await expect(
          card.getByRole('button', { name: 'Salva decisione' }),
        ).toBeEnabled();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await card.screenshot({
          path: testInfo.outputPath(`photo-card-${width}.png`),
        });
        await previews.last().focus();
        await page.keyboard.press('Enter');
        const viewer = page.getByRole('dialog', {
          name: 'Anteprima privata della fotografia 3',
        });
        await expect(viewer.getByRole('img')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(viewer).toHaveCount(0);
        await expect(previews.last()).toBeFocused();
      }
    },
  });
  await fixture.cleanup();
});
