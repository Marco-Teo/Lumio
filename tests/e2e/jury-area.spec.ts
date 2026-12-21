import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mediaRoot } from '@lumio/media/storage';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import { releaseJuryImages } from '../../apps/web/src/server/jury/access';
import { revokeJuryAssignment } from '../../apps/web/src/server/jury/preparation';

test('jury area uses real grants, private images and removes photographs after revocation', async ({
  page,
  context,
  request,
}) => {
  const f = await juryAccessFixture();
  try {
    for (const method of ['get', 'head'] as const) {
      expect((await request[method]('/api/jury/assignments')).status()).toBe(
        401,
      );
      expect(
        (
          await request[method]('/api/jury/assignments', {
            headers: Object.fromEntries(requestHeaders(f.legacyCookie)),
          })
        ).status(),
      ).toBe(403);
    }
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
    const head = await page.request.head('/api/jury/assignments');
    expect(head.status()).toBe(200);
    expect(head.headers()['cache-control']).toContain('no-store');
    expect((await head.body()).length).toBe(0);
    await page.goto('/account');
    await page.getByRole('link', { name: 'Area giuria', exact: true }).click();
    await expect(
      page.getByText('In attesa del rilascio', { exact: true }),
    ).toBeVisible();
    await releaseJuryImages(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
    });
    await page.reload();
    await page.getByRole('button', { name: /Apri sezione/ }).click();
    await expect(page.locator('.jury-thumbnail img')).toHaveCount(1);
    await page.getByRole('button', { name: /Apri opera/ }).click();
    const viewer = page.getByRole('dialog');
    await expect(viewer).toBeVisible();
    await expect(viewer.getByText(/Sequenza fotografie: 1 di 1/)).toBeVisible();
    await expect(viewer.locator('img')).toHaveAttribute('src', /^blob:/);
    await viewer.getByRole('button', { name: 'Aumenta zoom' }).click();
    await expect(viewer.locator('output')).toHaveText('150%');
    await viewer.getByRole('button', { name: 'Ripristina zoom' }).click();
    await expect(viewer.locator('output')).toHaveText('100%');
    await expect(viewer.locator('img')).toHaveCSS('object-fit', 'contain');
    await expect(viewer.locator('img')).toHaveCSS('filter', 'none');
    for (const width of [320, 390, 568, 768, 844, 1024, 1280, 1440]) {
      const height = width === 568 ? 320 : width === 844 ? 390 : 844;
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await viewer.evaluate(
          (node) =>
            node.scrollWidth <= node.clientWidth &&
            node.scrollHeight <= node.clientHeight + 1,
        ),
      ).toBe(true);
      await expect(viewer.locator('.jury-viewer-bar button')).toHaveCSS(
        'white-space',
        'nowrap',
      );
      await page.screenshot({ path: `test-results/jury-viewer-${width}.png` });
    }
    if (await page.evaluate(() => document.fullscreenEnabled)) {
      await viewer
        .getByRole('button', { name: 'Schermo intero', exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => !!document.fullscreenElement))
        .toBe(true);
      await viewer
        .getByRole('button', { name: 'Esci dallo schermo intero', exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => !!document.fullscreenElement))
        .toBe(false);
    }
    await page.keyboard.press('Escape');
    await expect(viewer).not.toBeVisible();
    await expect(
      page.getByRole('button', { name: /Apri opera/ }),
    ).toBeFocused();
    await revokeJuryAssignment(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
      assignmentId: f.assignment.id,
      version: 1,
    });
    // Image revalidation and discovery can both detect revocation first.
    // Prove the authoritative refusal as well as either precise denial message.
    const revokedWorks = await page.request.get(
      `/api/jury/editions/${f.edition.id}/sections/S/works`,
    );
    expect(revokedWorks.status()).toBe(404);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      /non più autorizzato|incarico non è più attivo/,
      {
        timeout: 20000,
      },
    );
    await expect(page.locator('.jury-thumbnail img')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /Apri sezione/ }),
    ).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});

test('viewer keyboard, touch gestures and incremental gallery work without storing images', async ({
  page,
  context,
}) => {
  const f = await juryAccessFixture();
  try {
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
    const bytes = await readFile(
      resolve(mediaRoot(), f.org, 'jury', f.image.id),
    );
    const metadata = {
      editionId: f.edition.id,
      editionName: 'Edizione test',
      sectionCode: 'S',
      sectionName: 'Paesaggi',
      status: 'available',
      startsAt: f.at(-1),
      endsAt: f.at(1),
      timeZone: 'Europe/Rome',
    };
    await page.route('**/api/jury/assignments', (route) =>
      route.fulfill({ json: [metadata] }),
    );
    const works = Array.from({ length: 8 }, () => ({
      code: randomUUID(),
      photos: [{ assetId: randomUUID(), position: 1 }],
    }));
    // This test supplies an illustrative listing, not a released voting manifest.
    // Model its inactive voting API as well; real authorization is tested separately.
    await page.route('**/sections/S/works/*/vote', (route) =>
      route.fulfill({
        status: 404,
        json: {
          code: 'VOTING_UNAVAILABLE',
          message: 'Votazione non attivata',
          requestId: randomUUID(),
          outcome: 'not-applied',
        },
      }),
    );
    await page.route('**/sections/S/works', (route) =>
      route.fulfill({
        json: { items: works.slice(0, 6), next: works[5].code },
      }),
    );
    await page.route('**/sections/S/works?after=*', (route) =>
      route.fulfill({ json: { items: works.slice(6), next: null } }),
    );
    await page.route('**/sections/S/images/*', (route) =>
      route.fulfill({
        contentType: 'image/png',
        headers: { 'cache-control': 'private, no-store' },
        body: bytes,
      }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/jury');
    await expect(
      page.getByText('Consultazione disponibile', { exact: true }),
    ).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await expect(page.getByText(/Consultazione in pausa/)).toHaveCount(0);
    await page.getByRole('button', { name: /Apri sezione/ }).click();
    await expect(page.locator('.jury-thumbnail')).toHaveCount(6);
    await page.locator('.jury-thumbnail').first().click();
    const viewer = page.getByRole('dialog'),
      viewport = viewer.locator('.jury-viewport');
    await viewport.focus();
    await page.keyboard.press('ArrowRight');
    await expect(viewer.getByText(/2 di 6 caricate/)).toBeVisible();
    await page.keyboard.press('+');
    await expect(viewer.locator('output')).toHaveText('150%');
    await page.keyboard.press('ArrowRight');
    await expect(viewer.getByText(/2 di 6 caricate/)).toBeVisible();
    await viewport.dispatchEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 100,
      clientY: 100,
    });
    await viewport.dispatchEvent('pointerdown', {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 200,
      clientY: 100,
    });
    await viewport.dispatchEvent('pointermove', {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 300,
      clientY: 100,
    });
    await expect(viewer.locator('output')).toHaveText('300%');
    await viewport.dispatchEvent('pointerup', { pointerId: 1 });
    await viewport.dispatchEvent('pointermove', {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 320,
      clientY: 100,
    });
    await expect(viewer.locator('.jury-photo-plane')).toHaveAttribute(
      'style',
      /translate\(20px, 0px\)/,
    );
    await viewport.dispatchEvent('pointerup', { pointerId: 2 });
    await viewer.getByRole('button', { name: 'Ripristina zoom' }).click();
    await viewport.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(viewer.getByText(/1 di 6 caricate/)).toBeVisible();
    await viewer.locator('.jury-viewer-frame').evaluate((node) =>
      Object.defineProperty(node, 'requestFullscreen', {
        value: undefined,
        configurable: true,
      }),
    );
    await viewer
      .getByRole('button', { name: 'Schermo intero', exact: true })
      .click();
    await expect(
      viewer.getByText('Schermo intero non supportato da questo browser.'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Carica altre fotografie' }).click();
    await expect(page.locator('.jury-thumbnail')).toHaveCount(2); // only the next images are mounted
    await expect(
      page.getByRole('button', { name: 'Carica altre fotografie' }),
    ).toHaveCount(0);
    await page.screenshot({
      path: 'test-results/jury-area-mobile.png',
      fullPage: true,
    });
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {
        value: true,
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      Reflect.deleteProperty(document, 'hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.getByText(/Consultazione in pausa/)).toBeVisible();
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await expect(page.locator('.jury-thumbnail img')).toHaveCount(0);
    await page.route('**/api/jury/assignments', (route) =>
      route.fulfill({ status: 401, json: { message: 'Sessione scaduta' } }),
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
    await expect(page.locator('.jury-thumbnail img')).toHaveCount(0);
  } finally {
    await f.cleanup();
  }
});

test('50, 200 and 500 photos paginate without gaps, bound live blobs and serialize transfers; a stalled access check fails closed', async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  const f = await juryAccessFixture();
  let releaseCheck = () => {};
  try {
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
    await page.addInitScript(() => {
      const metrics = { live: new Set<string>(), max: 0 };
      (
        window as Window & { juryBlobMetrics?: typeof metrics }
      ).juryBlobMetrics = metrics;
      const create = URL.createObjectURL.bind(URL),
        revoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        const url = create(blob);
        metrics.live.add(url);
        metrics.max = Math.max(metrics.max, metrics.live.size);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        metrics.live.delete(url);
        revoke(url);
      };
    });
    const bytes = await readFile(
      resolve(mediaRoot(), f.org, 'jury', f.image.id),
    );
    const metadata = {
      editionId: f.edition.id,
      editionName: 'Edizione test',
      sectionCode: 'S',
      sectionName: 'Paesaggi',
      status: 'available',
      startsAt: f.at(-1),
      endsAt: f.at(1),
      timeZone: 'Europe/Rome',
    };
    let stall = false,
      stalled = 0,
      entered!: () => void;
    const started = new Promise<void>((r) => {
      entered = r;
    });
    const gate = new Promise<void>((r) => {
      releaseCheck = r;
    });
    await page.route('**/api/jury/assignments', async (route) => {
      if (stall) {
        stalled++;
        entered();
        await gate;
      }
      await route.fulfill({ json: [metadata] }).catch(() => {});
    });
    let active = 0,
      maximum = 0;
    const downloads: string[] = [];
    await page.route('**/sections/S/images/*', async (route) => {
      active++;
      maximum = Math.max(maximum, active);
      downloads.push(route.request().url().split('/').at(-1)!);
      try {
        await new Promise((r) => setTimeout(r, 5));
        await route.fulfill({
          contentType: 'image/png',
          headers: { 'cache-control': 'private, no-store' },
          body: bytes,
        });
      } finally {
        active--;
      }
    });
    for (const count of [50, 200, 500]) {
      const works = Array.from({ length: count }, () => ({
        code: randomUUID(),
        photos: [{ position: 1, assetId: randomUUID() }],
      }));
      await page.unroute('**/sections/S/works*');
      await page.route('**/sections/S/works*', (route) => {
        const after = new URL(route.request().url()).searchParams.get('after');
        const first = after ? works.findIndex((w) => w.code === after) + 1 : 0;
        const items = works.slice(first, first + 50);
        return route.fulfill({
          json: { items, next: first + 50 < count ? items.at(-1)!.code : null },
        });
      });
      downloads.length = 0;
      await page.goto('/jury');
      await page.getByRole('button', { name: /Apri sezione/ }).click();
      for (let first = 0; first < count; first += 6) {
        const expected = works.slice(first, first + 6);
        await expect(page.locator('.jury-thumbnail')).toHaveCount(
          expected.length,
        );
        await expect
          .poll(() =>
            page
              .locator('.jury-thumbnail')
              .evaluateAll((nodes) =>
                nodes.map((node) => node.getAttribute('aria-label')),
              ),
          )
          .toEqual(expected.map((w) => `Apri opera ${w.code}, fotografia 1`));
        await expect(page.locator('.jury-thumbnail img')).toHaveCount(
          expected.length,
        );
        if (first + 6 < count)
          await page
            .getByRole('button', { name: 'Carica altre fotografie' })
            .click();
      }
      expect(downloads).toEqual(works.map((w) => w.photos[0].assetId));
      expect(maximum).toBe(1);
      expect(
        await page.evaluate(
          () =>
            (window as Window & { juryBlobMetrics?: { max: number } })
              .juryBlobMetrics!.max,
        ),
      ).toBeLessThanOrEqual(6);
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await expect(page.locator('.jury-thumbnail img')).toHaveCount(0);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as Window & { juryBlobMetrics?: { live: Set<string> } })
                .juryBlobMetrics!.live.size,
          ),
        )
        .toBe(0);
    }
    await page.getByRole('button', { name: /Apri sezione/ }).click();
    await expect(page.locator('.jury-thumbnail img')).toHaveCount(6);
    stall = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await started;
    await page.evaluate(() => {
      for (let i = 0; i < 10; i++) window.dispatchEvent(new Event('focus'));
    });
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'Verifica dell’accesso non riuscita',
      { timeout: 15000 },
    );
    expect(stalled).toBe(1);
    await expect(page.locator('.jury-thumbnail img')).toHaveCount(0);
  } finally {
    releaseCheck();
    await f.cleanup();
  }
});

test('calendar expiry clears an open viewer and pagehide cancels obsolete listing and image requests', async ({
  page,
  context,
}) => {
  const f = await juryAccessFixture();
  const releases: (() => void)[] = [];
  try {
    // The viewer also reads the real voting endpoint. A mocked available
    // gallery must not contradict its actual grant or frozen work identity.
    await releaseJuryImages(f.admin, f.org, f.edition.id, {
      editionVersion: 1,
    });
    const work = await f.owner.juryReleaseWork.findFirstOrThrow({
      where: { releaseId: f.frozen.id, sectionCode: 'S' },
    });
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
    await page.clock.install();
    const bytes = await readFile(
      resolve(mediaRoot(), f.org, 'jury', f.image.id),
    );
    const metadata = {
      editionId: f.edition.id,
      editionName: 'Edizione test',
      sectionCode: 'S',
      sectionName: 'Paesaggi',
      status: 'available',
      startsAt: f.at(-1),
      endsAt: new Date(Date.now() + 5000).toISOString(),
      timeZone: 'Europe/Rome',
    };
    await page.route('**/api/jury/assignments', (route) =>
      route.fulfill({ json: [metadata] }),
    );
    const result = {
      items: [
        {
          code: work.anonymousCode,
          photos: [{ position: 1, assetId: f.image.id }],
        },
      ],
      next: null,
    };
    await page.route('**/sections/S/works*', (route) =>
      route.fulfill({ json: result }),
    );
    await page.route('**/sections/S/images/*', (route) =>
      route.fulfill({ contentType: 'image/png', body: bytes }),
    );
    await page.goto('/jury');
    await page.getByRole('button', { name: /Apri sezione/ }).click();
    await page.getByRole('button', { name: /Apri opera/ }).click();
    await expect(page.getByRole('dialog').locator('img')).toHaveAttribute(
      'src',
      /^blob:/,
    );
    await page.clock.fastForward(6000);
    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'Il periodo di consultazione indicato è terminato',
    );
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.jury-thumbnail img')).toHaveCount(0);
    metadata.endsAt = f.at(1);
    for (const segment of ['works*', 'images/*']) {
      let entered!: () => void, release!: () => void;
      const started = new Promise<void>((r) => {
        entered = r;
      });
      const gate = new Promise<void>((r) => {
        release = r;
      });
      releases.push(release);
      let block = true;
      await page.route(`**/sections/S/${segment}`, async (route) => {
        if (!block) {
          await route.fallback();
          return;
        }
        block = false;
        entered();
        await gate;
        await route.fallback().catch(() => {});
      });
      if (segment === 'works*')
        await page
          .getByRole('button', { name: 'Aggiorna elenco', exact: true })
          .click();
      await page.getByRole('button', { name: /Apri sezione/ }).click();
      await started;
      const failed = page.waitForEvent('requestfailed', {
        predicate: (req) =>
          req
            .url()
            .includes(
              `/sections/S/${segment === 'works*' ? 'works' : 'images/'}`,
            ),
      });
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      release();
      await failed;
      await expect(page.locator('.jury-thumbnail')).toHaveCount(0);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  } finally {
    for (const release of releases) release();
    await f.cleanup();
  }
});
