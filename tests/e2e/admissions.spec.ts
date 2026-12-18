import { test, expect, type BrowserContext } from '@playwright/test';
import { juryAccessFixture } from '../fixtures/jury-access';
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
test('organizer reviews works, participant sees private outcomes and organizer freezes and releases explicitly', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(90000);
  const participantContext = await browser.newContext(),
    participantPage = await participantContext.newPage();
  let participantCookie = '',
    registration = '',
    url = '';
  const fixture = await juryAccessFixture({
    participantSession: true,
    beforeFreeze: async ({
      org,
      editionId,
      registrationId,
      admin,
      participantCookie: received,
    }) => {
      participantCookie = received!;
      registration = registrationId;
      await cookies(context, admin.cookie);
      url = `/organizations/${org}/editions/${editionId}/works`;
      await page.goto(`/organizations/${org}`);
      await page
        .getByRole('link', { name: 'Iscrizioni e opere — Preparazione giuria' })
        .click();
      await expect(page).toHaveURL(new RegExp(`/editions/${editionId}/works`));
      const header = page.getByRole('navigation', {
        name: 'Navigazione principale',
      });
      await expect(
        header.getByRole('link', { name: 'Le mie iscrizioni' }),
      ).toHaveCount(0);
      await expect(header.getByRole('link', { name: 'Esplora' })).toHaveCount(
        0,
      );
      await expect(
        page.getByText('2 opere nel filtro.', { exact: false }),
      ).toBeVisible();
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
      }
      const work = page
        .locator('article')
        .filter({
          has: page.getByRole('heading', {
            name: 'Identifying private title',
            exact: true,
          }),
        })
        .first();
      await page
        .getByLabel('Fine votazioni', { exact: true })
        .fill('2030-01-01T12:00');
      await expect(work.getByRole('img').first()).toBeVisible();
      const preview = work.getByRole('img', {
        name: 'Anteprima privata della fotografia 1',
      });
      await expect(preview).toBeVisible();
      const previewUrl = (await preview.getAttribute('src'))!;
      const head = await page.request.head(previewUrl);
      expect(head.status()).toBe(200);
      expect(head.headers()['cache-control']).toContain('no-store');
      expect((await head.body()).length).toBe(0);
      await work
        .getByRole('combobox', { name: 'Esito', exact: true })
        .selectOption('rejected');
      await work
        .getByLabel('Motivazione', { exact: false })
        .fill('Non pertinente al tema');
      await work.getByRole('button', { name: 'Salva decisione' }).focus();
      await page.keyboard.press('Enter');
      await page
        .getByRole('dialog', { name: 'Conferma rifiuto' })
        .getByRole('button', { name: 'Conferma rifiuto', exact: true })
        .click();
      await expect(
        page.getByRole('status').filter({ hasText: 'Decisione salvata' }),
      ).toBeVisible();
      await expect(
        page.getByLabel('Fine votazioni', { exact: true }),
      ).toHaveValue('2030-01-01T12:00');
      await cookies(participantContext, participantCookie);
      expect((await participantContext.request.get(previewUrl)).status()).toBe(
        403,
      );
      await participantPage.goto(`/registrations/${registration}`);
      await expect(
        participantPage
          .getByRole('region', { name: 'Esiti delle opere' })
          .getByText('Motivazione: Non pertinente al tema')
          .first(),
      ).toBeVisible();
      await participantPage
        .getByRole('button', { name: 'Segna come letta' })
        .first()
        .click();
      await expect(
        participantPage.getByRole('checkbox', {
          name: /Ricevi email riepilogative/,
        }),
      ).toBeEnabled();
      let failRefresh = true;
      await participantPage.route(
        '**/api/account/notifications?**',
        async (route) => {
          if (failRefresh && route.request().method() === 'GET') {
            failRefresh = false;
            await route.abort();
          } else await route.continue();
        },
      );
      await participantPage
        .getByRole('checkbox', { name: /Ricevi email riepilogative/ })
        .uncheck();
      await expect(
        participantPage.getByRole('checkbox', {
          name: /Ricevi email riepilogative/,
        }),
      ).toBeEnabled();
      await expect(
        participantPage
          .getByRole('region', { name: 'Esiti delle opere' })
          .getByRole('alert'),
      ).toContainText('Modifica salvata. Impossibile aggiornare il riepilogo');
      await expect(
        participantPage.getByRole('checkbox', {
          name: /Ricevi email riepilogative/,
        }),
      ).not.toBeChecked();
      await participantPage.unroute('**/api/account/notifications?**');
      await participantPage.reload();
      await expect(
        participantPage.getByRole('checkbox', {
          name: /Ricevi email riepilogative/,
        }),
      ).not.toBeChecked();
      await expect(
        participantPage
          .getByRole('navigation', { name: 'Navigazione principale' })
          .getByRole('link', { name: 'Le mie iscrizioni' }),
      ).toBeVisible();
      // A changed decision supersedes the earlier rejection.
      await work
        .getByRole('combobox', { name: 'Esito', exact: true })
        .selectOption('admitted');
      await work.getByRole('button', { name: 'Salva decisione' }).click();
      await expect(work.getByText(/Sezione .*Ammessa/)).toBeVisible();
      const other = page
        .locator('article')
        .filter({
          has: page.getByRole('heading', {
            name: 'Identifying private title',
            exact: true,
          }),
        })
        .nth(1);
      await other.getByRole('button', { name: 'Salva decisione' }).click();
      await expect(other.getByText(/Sezione .*Ammessa/)).toBeVisible();
      await page
        .getByRole('button', { name: 'Carica opere selezionabili' })
        .click();
      const selection = page.locator('#manifest-selection');
      await expect(selection.getByRole('checkbox')).toHaveCount(2);
      for (const checkbox of await selection.getByRole('checkbox').all())
        await checkbox.check();
      page.once('dialog', (dialog) => dialog.accept());
      await selection
        .getByRole('button', { name: 'Congela selezione' })
        .click();
      await expect(
        page.getByText(
          'Manifest congelato. Ora puoi preparare le copie private.',
          { exact: true },
        ),
      ).toBeVisible();
    },
  });
  try {
    await page.goto(url);
    // The isolated worker may already own the copy jobs when the fixture returns.
    const copies = page.getByRole('region', {
      name: 'Preparazione privata delle copie giuria',
    });
    await expect
      .poll(
        async () => {
          if (
            await copies
              .getByRole('button', { name: 'Rilascia immagini alla giuria' })
              .isVisible()
          )
            return true;
          await copies
            .getByRole('button', { name: 'Aggiorna stato copie' })
            .click();
          return false;
        },
        { timeout: 20000 },
      )
      .toBe(true);
    await expect(
      page.getByRole('button', { name: 'Rilascia immagini alla giuria' }),
    ).toBeEnabled();
    page.once('dialog', (dialog) => dialog.accept());
    await page
      .getByRole('button', { name: 'Rilascia immagini alla giuria' })
      .click();
    await expect(page.getByText(/Rilascio confermato/)).toBeVisible();
    await participantPage.reload();
    await expect(participantPage.getByText(/Esito superato/)).toHaveCount(0);
    await expect(participantPage.locator('.admission-notice')).toHaveCount(2);
    await page.goto('/editions');
    await expect(
      page
        .getByRole('navigation', { name: 'Navigazione principale' })
        .getByRole('link', { name: 'Le mie iscrizioni' }),
    ).toBeVisible();
  } finally {
    await participantContext.close();
    await fixture.cleanup();
  }
});
