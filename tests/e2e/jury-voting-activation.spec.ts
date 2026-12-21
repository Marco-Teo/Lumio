import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { juryVotingFixture } from '../fixtures/jury-voting';
import { juryAccessFixture } from '../fixtures/jury-access';

async function login(context: BrowserContext, cookie: string) {
  await context.clearCookies();
  await context.addCookies(
    cookie.split('; ').map((pair) => {
      const i = pair.indexOf('=');
      return {
        name: pair.slice(0, i),
        value: pair.slice(i + 1),
        url: 'http://127.0.0.1:3100',
      };
    }),
  );
}
async function screenshots(
  page: Page,
  state: string,
  panel?: ReturnType<Page['getByRole']>,
) {
  for (const [label, width, height] of [
    ['desktop', 1280, 900],
    ['mobile', 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    if (panel) await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/b331-${state}-${label}.png`,
      fullPage: !!panel,
    });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}
test('organizer explicitly confirms and activates; juror evaluates the entire portfolio and reloads', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const f = await juryVotingFixture({ activate: false });
  try {
    await login(context, f.admin.cookie);
    await page.goto(`/organizations/${f.org}/editions/${f.edition.id}/works`);
    const settings = page.getByRole('region', {
      name: 'Gestione delle votazioni',
    });
    await expect(settings).toContainText('Da confermare');
    await expect(settings).toContainText('Non attivata');
    await expect(
      settings.getByRole('button', { name: 'Conferma le regole', exact: true }),
    ).toBeDisabled();
    await screenshots(page, 'regole-da-confermare', settings);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    const confirmation = settings.getByRole('checkbox', {
      name: 'Ho letto e confermo le regole immutabili',
    });
    await confirmation.focus();
    await page.keyboard.press('Space');
    // A real GET response captured before confirmation must not restore the old
    // administrative state if it is delivered after the committed POST.
    const overviewUrl = `**/api/v1/organizations/${f.org}/jury/${f.edition.id}?operation=voting`;
    let releaseRead!: () => void, enteredRead!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      enteredRead = resolve;
    });
    await page.route(overviewUrl, async (route) => {
      const response = await route.fetch();
      enteredRead();
      await gate;
      await route.fulfill({ response });
    });
    await settings
      .getByRole('button', { name: 'Aggiorna stato votazioni' })
      .click();
    await entered;
    await settings
      .getByRole('button', { name: 'Conferma le regole', exact: true })
      .click();
    await expect(settings.getByRole('status')).toHaveText(
      'Regole confermate dal server.',
    );
    await expect(settings).toContainText('Confermate e immutabili');
    const delivered = page.waitForResponse((response) =>
      response.url().endsWith('?operation=voting'),
    );
    releaseRead();
    await (await delivered).finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(
      settings.getByRole('button', { name: 'Conferma le regole', exact: true }),
    ).toHaveCount(0);
    await page.unroute(overviewUrl);
    await expect(
      settings.getByRole('button', {
        name: 'Attiva la votazione',
        exact: true,
      }),
    ).toBeDisabled();
    await screenshots(page, 'regole-confermate', settings);
    await settings
      .getByRole('checkbox', {
        name: 'Confermo di voler attivare la votazione',
      })
      .check();
    await screenshots(page, 'conferma-attivazione', settings);
    await settings
      .getByRole('button', { name: 'Attiva la votazione', exact: true })
      .click();
    await expect(settings.getByRole('status')).toContainText(
      'Attivazione confermata dal server',
    );
    await expect(settings).toContainText('Votazione in corso');
    await screenshots(page, 'votazione-attivata', settings);
    await page.reload();
    await expect(settings).toContainText('Confermate e immutabili');
    await expect(
      settings.getByRole('button', {
        name: 'Attiva la votazione',
        exact: true,
      }),
    ).toHaveCount(0);
    expect(
      await f.owner.auditEvent.count({
        where: {
          organizationId: f.org,
          action: { in: ['jury.voting.confirmed', 'jury.voting.activated'] },
        },
      }),
    ).toBe(2);

    await login(context, f.verifiedCookie);
    if (process.env.LUMIO_VOTING_VISUAL_PHOTO) {
      const body = await readFile(process.env.LUMIO_VOTING_VISUAL_PHOTO);
      await page.route('**/api/jury/editions/*/sections/*/images/*', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'image/png',
          body,
          headers: { 'Cache-Control': 'private, no-store' },
        }),
      );
    }
    await page.goto('/jury');
    await page.getByRole('button', { name: /Apri sezione/ }).click();
    await page
      .getByRole('button', { name: /Apri opera/ })
      .first()
      .click();
    const panel = page.getByRole('region', { name: 'Valutazione dell’opera' });
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    await expect(page.getByRole('dialog')).toContainText(
      'Nel portfolio: fotografia 1 di 2',
    );
    await screenshots(page, 'giurato-non-valutata');
    await panel
      .getByRole('button', { name: 'Punteggio 3', exact: true })
      .click();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 3/5');
    await page.getByRole('button', { name: 'Successiva', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText(
      'Nel portfolio: fotografia 2 di 2',
    );
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 3/5');
    await panel
      .getByRole('button', { name: 'Punteggio 4', exact: true })
      .click();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 4/5');
    await screenshots(page, 'giurato-voto-modificato');
    await panel
      .getByRole('button', { name: 'Astensione', exact: true })
      .click();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Astensione registrata');
    await screenshots(page, 'giurato-astensione');
    await page.reload();
    await page.getByRole('button', { name: /Apri sezione/ }).click();
    await page
      .getByRole('button', { name: /Apri opera/ })
      .first()
      .click();
    await expect(panel.getByRole('status')).toHaveText('Astensione registrata');
    for (const [width, height] of [
      [320, 844],
      [768, 1024],
      [844, 390],
      [1280, 900],
    ]) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(
        panel.getByRole('button', { name: 'Punteggio 1', exact: true }),
      ).toBeVisible();
    }
    for (const [label, width, height] of [
      ['desktop', 1280, 900],
      ['mobile', 390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page
        .getByRole('button', { name: 'Schermo intero', exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => !!document.fullscreenElement))
        .toBe(true);
      await page.screenshot({
        path: `test-results/b331-giurato-schermo-intero-${label}.png`,
      });
      await page
        .getByRole('button', { name: 'Esci dallo schermo intero', exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => !!document.fullscreenElement))
        .toBe(false);
    }
    // Historical activation remains recorded after archival, without implying
    // that an archived edition is currently available for voting.
    await f.owner.edition.update({
      where: { id: f.edition.id },
      data: { status: 'archived' },
    });
    await login(context, f.admin.cookie);
    await page.goto(`/organizations/${f.org}/editions/${f.edition.id}/works`);
    await expect(settings).toContainText(
      'Edizione archiviata: votazione non disponibile.',
    );
    await expect(settings).not.toContainText('Votazione in corso');
    await expect(
      settings.getByRole('button', {
        name: 'Attiva la votazione',
        exact: true,
      }),
    ).toHaveCount(0);
  } finally {
    await page.goto('about:blank');
    await f.cleanup();
  }
});

test('unsupported voting method remains configured without administrative conversion controls', async ({
  page,
  context,
}) => {
  const f = await juryAccessFixture({
    votingMethod: '1-10',
    processImages: false,
  });
  try {
    await login(context, f.admin.cookie);
    await page.goto(`/organizations/${f.org}/editions/${f.edition.id}/works`);
    const settings = page.getByRole('region', {
      name: 'Gestione delle votazioni',
    });
    await expect(settings).toContainText('Punteggio 1–10');
    await expect(settings).toContainText(
      'Modalità del manifest non supportata',
    );
    await expect(
      settings.getByRole('button', { name: 'Conferma le regole', exact: true }),
    ).toHaveCount(0);
    await expect(
      settings.getByRole('button', {
        name: 'Attiva la votazione',
        exact: true,
      }),
    ).toHaveCount(0);
    await screenshots(page, 'modalita-non-supportata', settings);
    expect(
      await f.owner.juryVotingRules.count({ where: { organizationId: f.org } }),
    ).toBe(0);
  } finally {
    await page.goto('about:blank');
    await f.cleanup();
  }
});

test('administrative confirmation and activation remain explicit with touch controls at 320px', async ({
  browser,
}) => {
  const f = await juryVotingFixture({ activate: false });
  const context = await browser.newContext({
    viewport: { width: 320, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  try {
    await login(context, f.admin.cookie);
    await page.goto(`/organizations/${f.org}/editions/${f.edition.id}/works`);
    const settings = page.getByRole('region', {
      name: 'Gestione delle votazioni',
    });
    await settings
      .getByRole('checkbox', {
        name: 'Ho letto e confermo le regole immutabili',
      })
      .tap();
    await settings
      .getByRole('button', { name: 'Conferma le regole', exact: true })
      .tap();
    await expect(settings).toContainText('Confermate e immutabili');
    await expect(settings).toContainText('Non attivata');
    await settings
      .getByRole('checkbox', {
        name: 'Confermo di voler attivare la votazione',
      })
      .tap();
    await settings
      .getByRole('button', { name: 'Attiva la votazione', exact: true })
      .tap();
    await expect(settings.getByRole('status')).toContainText(
      'Attivazione confermata dal server',
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  } finally {
    await context.close();
    await f.cleanup();
  }
});
