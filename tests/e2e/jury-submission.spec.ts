import { test, expect } from '@playwright/test';
import { juryAccessFixture } from '../fixtures/jury-access';
import { admitReady } from '../fixtures/admit-ready';

test('organizer distinguishes admission from submission on mobile and desktop', async ({
  page,
  context,
}) => {
  const f = await juryAccessFixture({
    processImages: false,
    beforeFreeze: async (ctx) => {
      await admitReady(ctx.admin, ctx.org, ctx.editionId);
      const reg = await ctx.owner.registration.findUniqueOrThrow({
        where: { id: ctx.registrationId },
      });
      await ctx.owner.registration.update({
        where: { id: reg.id },
        data: {
          configurationSnapshot: {
            ...(reg.configurationSnapshot as object),
            submissionPolicy: { id: 'free-submission-v1' },
          },
        },
      });
      try {
        await context.addCookies(
          ctx.admin.cookie.split('; ').map((pair) => {
            const i = pair.indexOf('=');
            return {
              name: pair.slice(0, i),
              value: pair.slice(i + 1),
              url: 'http://127.0.0.1:3100',
            };
          }),
        );
        await page.goto(
          `/organizations/${ctx.org}/editions/${ctx.editionId}/works`,
        );
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          const card = page.locator('article').first();
          await expect(card).toContainText('Ammessa');
          await expect(card).toContainText('Verifica tecnica: completa');
          await expect(card).toContainText(
            'iscrizione non ancora inviata; opera non selezionabile per nuovi manifest',
          );
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          ).toBe(true);
        }
        await page
          .getByRole('button', { name: 'Carica opere selezionabili' })
          .focus();
        await page.keyboard.press('Enter');
        await expect(
          page.getByText('Nessuna opera selezionabile:', { exact: false }),
        ).toBeVisible();
      } finally {
        await ctx.owner.registration.update({
          where: { id: reg.id },
          data: { configurationSnapshot: reg.configurationSnapshot! },
        });
      }
    },
  });
  await f.cleanup();
});
