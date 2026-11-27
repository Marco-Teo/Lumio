import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';

test('approved logo preserves the mark, clears inner spaces and remains accessible and responsive', async ({
  page,
  request,
}, testInfo) => {
  const transparent = await request.get('/brand/lumio-logo.png');
  expect(transparent.status()).toBe(200);
  expect(
    createHash('sha256')
      .update(await transparent.body())
      .digest('hex'),
  ).toBe('750c9544a9961881ff609c029aa1d3a453c6cbf63ba9afd036839dd9957f5de6');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    const header = page.getByRole('banner');
    expect(
      await header.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    ).toBe('rgb(32, 33, 38)');
    const logo = header.getByRole('img', { name: 'Lumio', exact: true });
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('src', '/brand/lumio-logo.png');
    await expect(
      header.getByRole('link', { name: 'Lumio, home', exact: true }),
    ).toHaveAttribute('href', '/');
    await expect
      .poll(() =>
        logo.evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(832);
    const transparentPixels = await logo.evaluate((image: HTMLImageElement) => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return [
        [0, 0],
        [831, 239],
        [207, 111],
        [232, 116],
        [397, 146],
        [482, 136],
        [727, 136],
        [717, 126],
        [737, 126],
      ].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
    });
    expect(
      transparentPixels.every((pixel) => pixel.every((value) => value === 0)),
    ).toBe(true);
    const bounds = (await logo.boundingBox())!;
    expect(Math.abs(bounds.width / bounds.height - 832 / 240)).toBeLessThan(
      0.01,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const footer = page.getByRole('contentinfo');
    const footerLogo = footer.getByRole('img', { name: 'Lumio', exact: true });
    await footerLogo.scrollIntoViewIfNeeded();
    await expect(footerLogo).toBeVisible();
    await expect(footerLogo).toHaveAttribute('src', '/brand/lumio-logo.png');
    const footerBounds = (await footerLogo.boundingBox())!;
    expect(
      Math.abs(footerBounds.width / footerBounds.height - 832 / 240),
    ).toBeLessThan(0.01);
    await footer.screenshot({
      path: testInfo.outputPath(`lumio-footer-${width}.png`),
    });
    await header
      .getByRole('link', { name: 'Lumio, home', exact: true })
      .focus();
    await expect(
      header.getByRole('link', { name: 'Lumio, home', exact: true }),
    ).toBeFocused();
    await page.getByRole('heading', { level: 1 }).click();
    await header.screenshot({
      path: testInfo.outputPath(`lumio-header-${width}.png`),
    });
    await page.screenshot({
      path: testInfo.outputPath(`lumio-page-${width}.png`),
    });
  }
});

test('authentication and invitations share the global brand without duplicating it in the content', async ({
  page,
}, testInfo) => {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['login', 'register', 'invitations']) {
      await page.goto(`/${route}`);
      const header = page.getByRole('banner');
      const footer = page.getByRole('contentinfo');
      await expect(
        page.getByRole('img', { name: 'Lumio', exact: true }),
      ).toHaveCount(2);
      await expect(
        page.getByRole('main').getByRole('img', { name: 'Lumio' }),
      ).toHaveCount(0);
      const home = header.getByRole('link', {
        name: 'Lumio, home',
        exact: true,
      });
      await home.focus();
      await expect(home).toBeFocused();
      await page.getByRole('heading', { level: 1 }).click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await header.screenshot({
        path: testInfo.outputPath(`header-${route}-${width}.png`),
      });
      await page.screenshot({
        path: testInfo.outputPath(`${route}-${width}.png`),
      });
      await footer.scrollIntoViewIfNeeded();
      const footerLogo = footer.getByRole('img', {
        name: 'Lumio',
        exact: true,
      });
      await expect(footerLogo).toBeVisible();
      const logoBounds = (await footerLogo.boundingBox())!;
      const brandBounds = (await footer
        .locator('.footer-brand')
        .boundingBox())!;
      expect(Math.abs(logoBounds.x - brandBounds.x)).toBeLessThan(1);
      expect(logoBounds.width).toBe(144);
      // Hide only the sticky header in the footer capture so it cannot obscure its top.
      await footer.screenshot({
        path: testInfo.outputPath(`footer-${route}-${width}.png`),
        style: '.app-header { visibility: hidden; }',
      });
      await home.click();
      await expect(page).toHaveURL(/\/$/);
    }
  }
});
