import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { juryVotingFixture } from '../fixtures/jury-voting';
import { revokeJuryAssignment } from '../../apps/web/src/server/jury/preparation';

type Fixture = Awaited<ReturnType<typeof juryVotingFixture>>;
async function login(context: BrowserContext, f: Fixture) {
  await context.addCookies(
    f.verifiedCookie.split('; ').map((pair) => {
      const at = pair.indexOf('=');
      return {
        name: pair.slice(0, at),
        value: pair.slice(at + 1),
        url: 'http://127.0.0.1:3100',
      };
    }),
  );
}
async function open(page: Page) {
  await page.goto('/jury');
  await page.getByRole('button', { name: /Apri sezione/ }).click();
  await page
    .getByRole('button', { name: /Apri opera/ })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  return page.getByRole('region', { name: 'Valutazione dell’opera' });
}
async function shots(page: Page, state: string) {
  if (!process.env.LUMIO_VOTING_VISUAL_PHOTO) return;
  await expect
    .poll(() =>
      page
        .getByRole('dialog')
        .locator('img')
        .evaluate(
          (node: HTMLImageElement) => node.complete && node.naturalWidth > 0,
        ),
    )
    .toBe(true);
  for (const [label, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `test-results/b33-${state}-${label}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}
async function illustrativePhoto(page: Page) {
  if (!process.env.LUMIO_VOTING_VISUAL_PHOTO) return;
  // Optional local visual fixture only. Functional API tests use real private copies.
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

test('jury explicitly scores, edits, abstains and withdraws a portfolio without changing photograph controls', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const f = await juryVotingFixture();
  let release: (() => void) | undefined;
  try {
    await login(context, f);
    await illustrativePhoto(page);
    let voteReads = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/vote') && r.method() === 'GET') voteReads++;
    });
    const panel = await open(page);
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    await expect(panel.getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(panel).toContainText('intero portfolio (2 fotografie)');
    await expect(page.getByRole('dialog').locator('img')).toHaveAttribute(
      'src',
      /^blob:/,
    );
    await shots(page, 'non-valutata');
    await panel
      .getByRole('button', { name: 'Punteggio 3', exact: true })
      .focus();
    await page.keyboard.press('Space');
    await expect(panel.getByRole('status')).toHaveText('Modifica non salvata');
    await shots(page, 'modifica');
    await page.getByRole('button', { name: 'Successiva', exact: true }).click();
    await expect(
      panel.getByRole('button', { name: 'Punteggio 3', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(voteReads).toBe(1); // No per-photo request for a portfolio.
    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('button', { name: 'Torna alla griglia' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route(f.path, async (route) => {
      if (route.request().method() === 'POST') await gate;
      await route.continue();
    });
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Salvataggio in corso…');
    await shots(page, 'salvataggio');
    release!();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 3/5');
    await page.unroute(f.path);
    await shots(page, 'salvato');
    await expect(
      page.getByRole('dialog').getByText(/Sequenza fotografie: 2 di 2/),
    ).toBeVisible();
    await panel
      .getByRole('button', { name: 'Punteggio 5', exact: true })
      .click();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 5/5');
    await page.reload();
    await page.getByRole('button', { name: /Apri sezione/ }).click();
    await page
      .getByRole('button', { name: /Apri opera/ })
      .first()
      .click();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 5/5');
    await panel
      .getByRole('button', { name: 'Astensione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Modifica non salvata');
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Astensione registrata');
    await shots(page, 'astensione');
    await panel.getByRole('button', { name: 'Ritira', exact: true }).click();
    await expect(
      panel.getByRole('button', { name: 'Annulla', exact: true }),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(
      panel.getByRole('button', { name: 'Ritira', exact: true }),
    ).toBeFocused();
    await expect(page.getByRole('dialog')).toBeVisible();
    await panel.getByRole('button', { name: 'Ritira', exact: true }).click();
    await shots(page, 'conferma-ritiro');
    await panel
      .getByRole('button', { name: 'Conferma ritiro', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    await expect(
      panel.getByText('Valutazione ritirata', { exact: true }),
    ).toBeVisible();
    await shots(page, 'ritirata');
    for (const [width, height] of [
      [320, 844],
      [390, 844],
      [768, 1024],
      [844, 390],
      [1280, 900],
    ]) {
      await page.setViewportSize({ width, height });
      const dialog = page.getByRole('dialog');
      expect(await dialog.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(
        true,
      );
      expect(
        await dialog
          .locator('.jury-viewport')
          .evaluate((n) => n.getBoundingClientRect().height),
      ).toBeGreaterThanOrEqual(96);
      await expect(dialog.locator('img')).toHaveCSS('object-fit', 'contain');
      await expect(dialog.locator('.jury-viewer-frame')).toHaveCSS(
        'background-color',
        'rgb(24, 24, 24)',
      );
      await expect(
        panel.getByRole('button', { name: 'Punteggio 1', exact: true }),
      ).toHaveCSS('min-height', '44px');
      if (process.env.LUMIO_VOTING_VISUAL_PHOTO)
        await page.screenshot({
          path: `test-results/b33-responsive-${width}.png`,
        });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    if (await page.evaluate(() => document.fullscreenEnabled)) {
      await page
        .getByRole('button', { name: 'Schermo intero', exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => !!document.fullscreenElement))
        .toBe(true);
      await expect(
        panel.getByRole('button', { name: 'Punteggio 1', exact: true }),
      ).toBeVisible();
      await page
        .getByRole('button', { name: 'Esci dallo schermo intero', exact: true })
        .click();
    }
    await page.getByRole('button', { name: 'Aumenta zoom' }).click();
    await expect(page.getByRole('dialog').locator('output')).toHaveText('150%');
    await page.getByRole('button', { name: 'Ripristina zoom' }).click();
    await page.getByRole('button', { name: 'Torna alla griglia' }).click();
    await expect(page.locator('.jury-vote-indicator').first()).toHaveText(
      'Non valutata',
    );
    expect(await page.evaluate(() => Object.keys(localStorage).length)).toBe(0);
    expect(
      await f.owner.juryVote.count({ where: { organizationId: f.org } }),
    ).toBe(1);
  } finally {
    release?.();
    await f.cleanup();
  }
});

test('withdrawal isolates keyboard actions and cancellation preserves draft and saved vote', async ({
  page,
  context,
}) => {
  const f = await juryVotingFixture();
  try {
    await login(context, f);
    const panel = await open(page);
    const button = (name: string) =>
      panel.getByRole('button', { name, exact: true });
    const status = panel.getByRole('status');
    let writes = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/vote'))
        writes++;
    });
    await button('Punteggio 3').click();
    await button('Salva valutazione').click();
    await expect(status).toHaveText('Voto salvato: 3/5');
    await button('Punteggio 4').click();
    await expect(button('Salva valutazione')).toBeEnabled();
    const withdraw = button('Ritira');
    const cancel = button('Annulla');
    const confirm = button('Conferma ritiro');
    await withdraw.focus();
    for (const key of ['Enter', 'Escape']) {
      await page.keyboard.press('Enter');
      await expect(cancel).toBeFocused();
      for (const score of [1, 2, 3, 4, 5])
        await expect(button(`Punteggio ${score}`)).toBeDisabled();
      await expect(button('Astensione')).toBeDisabled();
      await expect(button('Salva valutazione')).toBeDisabled();
      await expect(withdraw).toBeDisabled();
      await expect(button('Ricarica voto')).toHaveCount(0);
      await page.keyboard.press('Tab');
      await expect(confirm).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(cancel).toBeFocused();
      await page.keyboard.press(key);
      await expect(withdraw).toBeFocused();
      await expect(status).toHaveText('Modifica non salvata');
      await expect(button('Punteggio 4')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(button('Salva valutazione')).toBeEnabled();
      expect(writes).toBe(1);
    }
    await button('Punteggio 3').click();
    const refreshed = page.waitForResponse(
      (response) =>
        response.url().endsWith('/vote') &&
        response.request().method() === 'GET',
    );
    await button('Ricarica voto').click();
    expect((await refreshed).status()).toBe(200);
    await expect(status).toHaveText('Voto salvato: 3/5');
    await withdraw.press('Enter');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Non valutata');
    await expect(button('Punteggio 1')).toBeFocused();
    expect(writes).toBe(2);
  } finally {
    await f.cleanup();
  }
});

test('two browser tabs detect version conflicts without silently overwriting a vote', async ({
  page,
  context,
}) => {
  const f = await juryVotingFixture();
  let second: Page | undefined;
  try {
    await login(context, f);
    await illustrativePhoto(page);
    const a = await open(page);
    second = await context.newPage();
    await illustrativePhoto(second);
    const b = await open(second);
    await expect(a.getByRole('status')).toHaveText('Non valutata');
    await expect(b.getByRole('status')).toHaveText('Non valutata');
    await a.getByRole('button', { name: 'Punteggio 2', exact: true }).click();
    await a
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(a.getByRole('status')).toHaveText('Voto salvato: 2/5');
    await b.getByRole('button', { name: 'Punteggio 4', exact: true }).click();
    await b
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(b.getByRole('status')).toHaveText('Conflitto');
    await expect(
      b.getByRole('button', { name: 'Salva valutazione', exact: true }),
    ).toBeDisabled();
    await shots(second, 'conflitto');
    second.once('dialog', (d) => d.accept());
    await b
      .getByRole('button', { name: 'Ricarica voto corrente', exact: true })
      .click();
    await expect(b.getByRole('status')).toHaveText('Voto salvato: 2/5');
    const vote = await f.owner.juryVote.findFirstOrThrow({
      where: { organizationId: f.org },
    });
    expect(vote.version).toBe(1);
    expect(vote.score).toBe(2);
  } finally {
    await second?.close();
    await f.cleanup();
  }
});

test('lost responses keep the command identity and historical receipts cannot replace newer state', async ({
  page,
  context,
}) => {
  const f = await juryVotingFixture();
  try {
    await login(context, f);
    await illustrativePhoto(page);
    const panel = await open(page);
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    let lostBody = '';
    await page.route(f.path, async (route) => {
      if (route.request().method() === 'POST' && !lostBody) {
        lostBody = route.request().postData()!;
        await route.fetch();
        await route.abort('failed');
      } else await route.continue();
    });
    await panel
      .getByRole('button', { name: 'Punteggio 3', exact: true })
      .click();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText(
      'Salvataggio non confermato',
    );
    await shots(page, 'non-confermato');
    await panel
      .getByRole('button', { name: 'Verifica esito', exact: true })
      .click();
    await expect(panel.getByText(/Stato corrente verificato/)).toBeVisible();
    let retryBody = '';
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/vote'))
        retryBody = r.postData()!;
    });
    await panel
      .getByRole('button', {
        name: 'Riprova lo stesso salvataggio',
        exact: true,
      })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 3/5');
    expect(retryBody).toBe(lostBody);
    lostBody = '';
    await panel
      .getByRole('button', { name: 'Punteggio 4', exact: true })
      .click();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText(
      'Salvataggio non confermato',
    );
    const fresh = await (await page.request.get(f.path)).json();
    const external = await page.request.post(f.path, {
      data: {
        ...JSON.parse(lostBody),
        expectedVersion: fresh.evaluation.version,
        commandId: crypto.randomUUID(),
        decision: { state: 'scored', score: 5 },
      },
      headers: { Origin: 'http://127.0.0.1:3100' },
    });
    expect(external.status()).toBe(200);
    await panel
      .getByRole('button', {
        name: 'Riprova lo stesso salvataggio',
        exact: true,
      })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Conflitto');
    await expect(panel.getByRole('alert')).toContainText(
      'corrente è più recente',
    );
    expect(
      (
        await f.owner.juryVote.findFirstOrThrow({
          where: { organizationId: f.org },
        })
      ).score,
    ).toBe(5);
  } finally {
    await f.cleanup();
  }
});

test('a timed-out save stays unconfirmed until an explicit retry succeeds', async ({
  page,
  context,
}) => {
  test.setTimeout(45000);
  const f = await juryVotingFixture();
  let release!: () => void;
  try {
    await login(context, f);
    const panel = await open(page);
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route(f.path, async (route) => {
      if (route.request().method() === 'POST') {
        await gate;
        await route.abort('failed').catch(() => {});
      } else await route.continue();
    });
    await panel
      .getByRole('button', { name: 'Punteggio 1', exact: true })
      .click();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(panel.getByRole('status')).toHaveText(
      'Salvataggio non confermato',
      { timeout: 16000 },
    );
    expect(
      await f.owner.juryVote.count({ where: { organizationId: f.org } }),
    ).toBe(0);
    release();
    await page.unroute(f.path);
    await panel
      .getByRole('button', {
        name: 'Riprova lo stesso salvataggio',
        exact: true,
      })
      .click();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 1/5');
  } finally {
    release?.();
    await f.cleanup();
  }
});

test('touch voting remains usable in portrait and landscape with neutral controls', async ({
  browser,
}) => {
  const f = await juryVotingFixture();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    await login(context, f);
    const page = await context.newPage();
    const panel = await open(page);
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    await panel.getByRole('button', { name: 'Punteggio 4', exact: true }).tap();
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .tap();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 4/5');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole('button', { name: 'Successiva', exact: true }).tap();
    await expect(panel.getByRole('status')).toHaveText('Voto salvato: 4/5');
    await expect(
      panel.getByRole('button', { name: 'Punteggio 4', exact: true }),
    ).toHaveCSS('background-color', 'rgb(238, 238, 238)');
    await page.getByRole('button', { name: 'Torna alla griglia' }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    await context.close();
    await f.cleanup();
  }
});

test('inactive rules hide voting controls; revocation and deadline remove access without saving drafts', async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  const inactive = await juryVotingFixture({ activate: false });
  try {
    await login(context, inactive);
    await illustrativePhoto(page);
    const panel = await open(page);
    await expect(panel.getByRole('status')).toHaveText(
      'Votazione non disponibile',
    );
    await expect(
      panel.getByRole('button', { name: 'Punteggio 1', exact: true }),
    ).toHaveCount(0);
    await shots(page, 'non-disponibile');
  } finally {
    await page.goto('about:blank');
    await inactive.cleanup();
  }
  const revoked = await juryVotingFixture();
  try {
    await login(context, revoked);
    const panel = await open(page);
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    await panel
      .getByRole('button', { name: 'Punteggio 2', exact: true })
      .click();
    await revokeJuryAssignment(revoked.admin, revoked.org, revoked.edition.id, {
      editionVersion: 1,
      assignmentId: revoked.assignment.id,
      version: 1,
    });
    await panel
      .getByRole('button', { name: 'Salva valutazione', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'non più autorizzato',
    );
    expect(
      await revoked.owner.juryVote.count({
        where: { organizationId: revoked.org },
      }),
    ).toBe(0);
  } finally {
    await page.goto('about:blank');
    await revoked.cleanup();
  }
  const closed = await juryVotingFixture();
  try {
    await closed.owner
      .$executeRaw`UPDATE jury_calendar SET "endsAt"=clock_timestamp()+interval '5 seconds' WHERE "editionId"=${closed.edition.id}`;
    await login(context, closed);
    const panel = await open(page);
    await expect(panel.getByRole('status')).toHaveText('Non valutata');
    await panel
      .getByRole('button', { name: 'Punteggio 1', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10000 });
    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'non confermata',
    );
    expect(
      await closed.owner.juryVote.count({
        where: { organizationId: closed.org },
      }),
    ).toBe(0);
  } finally {
    await closed.cleanup();
  }
});
