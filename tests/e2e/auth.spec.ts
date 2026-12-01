import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { createDatabase } from '@lumio/database';

import { emailLink, totp } from './helpers';
const origin = 'http://127.0.0.1:3100';
test('registration, verification, reset, revocation and MFA', async ({
  page,
  request,
}) => {
  const email = `e2e-${randomBytes(8).toString('hex')}@example.invalid`;
  const password = randomBytes(20).toString('hex');
  if (!process.env.MIGRATION_DATABASE_URL)
    throw new Error('E2E migration environment required');
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL);
  const organizationId = `e2e-org-${randomBytes(8).toString('hex')}`;
  try {
    await page.goto('/register');
    await page.getByLabel('Nome', { exact: true }).fill('Partecipante di test');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page.getByRole('status')).toContainText(
      'Controlla la tua email',
    );

    const denied = await request.post('/api/auth/sign-in/email', {
      headers: { Origin: origin },
      data: { email, password },
    });
    expect(denied.ok()).toBe(false);
    await page.goto(await emailLink(request, email, 'verify-email'));
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page).toHaveURL('/');
    await page.goto('/account');
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    const session = await page.context().request.get('/api/auth/get-session');
    const sessionData = (await session.json()) as { user: { id: string } };
    expect(sessionData.user.id).toBeTruthy();
    const person = await owner.person.findUnique({
      where: { userId: sessionData.user.id },
    });
    expect(person).not.toBeNull();
    await owner.organization.create({
      data: {
        id: organizationId,
        slug: organizationId,
        name: 'Organizzazione E2E',
        contactEmail: email,
        memberships: { create: { userId: sessionData.user.id } },
      },
    });
    expect(
      (
        await page
          .context()
          .request.get(`/api/v1/organizations/${organizationId}`)
      ).status(),
    ).toBe(403);
    const deniedTenant = await page
      .context()
      .request.get('/api/v1/organizations/demo-org-a');
    expect(deniedTenant.status()).toBe(404);

    // Reset while a browser session exists; reset must revoke it.
    await page.goto('/forgot-password');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page.getByRole('status')).toContainText('Se l’account esiste');
    const resetLink = await emailLink(request, email, 'reset-password');
    const expiredToken = randomBytes(24).toString('hex');
    const expiredId = `expired-${randomBytes(8).toString('hex')}`;
    await owner.verification.create({
      data: {
        id: expiredId,
        identifier: `reset-password:${expiredToken}`,
        value: sessionData.user.id,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    try {
      await page.goto(
        `/api/auth/reset-password/${expiredToken}?callbackURL=/reset-password`,
      );
      await expect(page.getByRole('status')).toContainText(
        'non valido o scaduto',
      );
      await expect(
        page.getByRole('button', { name: 'Continua', exact: true }),
      ).toBeDisabled();
      const expired = await request.post('/api/auth/reset-password', {
        headers: { Origin: origin },
        data: {
          token: expiredToken,
          newPassword: randomBytes(20).toString('hex'),
        },
      });
      expect(expired.status()).toBe(400);
      expect(await expired.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    } finally {
      await owner.verification.deleteMany({ where: { id: expiredId } });
    }
    await page.goto(resetLink);
    const validToken = new URL(page.url()).searchParams.get('token');
    expect(validToken).toBeTruthy();
    const newPassword = randomBytes(20).toString('hex');
    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page.getByRole('status')).toContainText('Password aggiornata');
    expect(
      await owner.session.count({ where: { userId: sessionData.user.id } }),
    ).toBe(0);
    const reusedReset = await request.post('/api/auth/reset-password', {
      headers: { Origin: origin },
      data: { token: validToken, newPassword: randomBytes(20).toString('hex') },
    });
    expect(reusedReset.status()).toBe(400);
    expect(await reusedReset.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    await page.goto('/account');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page).toHaveURL('/');
    await page.goto('/account');
    await page.getByLabel('Conferma password').fill(newPassword);
    await page.getByRole('button', { name: 'Configura autenticatore' }).click();
    const uri = await page.locator('.secret-uri').innerText();
    const backupCode = (await page.locator('pre').innerText()).split('\n')[0];
    await page.getByLabel('Codice autenticatore').fill(totp(uri));
    await page.getByRole('button', { name: 'Verifica e attiva' }).click();
    await expect(page.getByRole('status')).toContainText('attivata');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const hide = await page
        .getByRole('button', { name: 'Nascondi codici', exact: true })
        .boundingBox();
      const signOut = await page
        .getByRole('button', { name: 'Esci', exact: true })
        .boundingBox();
      expect(hide).not.toBeNull();
      expect(signOut).not.toBeNull();
      expect(
        signOut!.y >= hide!.y + hide!.height + 10 ||
          signOut!.x >= hide!.x + hide!.width + 10,
      ).toBe(true);
    }
    await page
      .getByRole('button', { name: 'Nascondi codici', exact: true })
      .click();
    await expect(page.locator('pre')).toHaveCount(0);
    await page.getByRole('button', { name: 'Esci', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/login?returnTo=/registrations');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page).toHaveURL(/\/two-factor\?returnTo=%2Fregistrations$/);
    expect(
      await (await page.context().request.get('/api/auth/get-session')).json(),
    ).toBeNull();
    await page.getByLabel('Codice autenticatore').fill(totp(uri));
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page).toHaveURL('/registrations');
    await page.goto('/account');
    expect(
      (
        await page
          .context()
          .request.get(`/api/v1/organizations/${organizationId}`)
      ).status(),
    ).toBe(200);
    await page.getByRole('button', { name: 'Esci', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(newPassword);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page).toHaveURL(/\/two-factor$/);
    await page.getByRole('button', { name: 'Usa codice di recupero' }).click();
    await page.getByLabel('Codice di recupero').fill(backupCode);
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page).toHaveURL('/');
    await page.goto('/account');
    const reused = await page
      .context()
      .request.post('/api/auth/two-factor/verify-backup-code', {
        headers: { Origin: origin },
        data: { code: backupCode },
      });
    expect(reused.ok()).toBe(false);
    const throttled = await request.post('/api/auth/sign-in/email', {
      headers: { Origin: origin },
      data: { email, password: newPassword },
    });
    expect(throttled.status()).toBe(429);
  } finally {
    await owner.organizationMembership.deleteMany({
      where: { organizationId },
    });
    await owner.organization.deleteMany({ where: { id: organizationId } });
    await owner.$disconnect();
  }
});

test('password recovery is reachable by keyboard, responsive and handles failed requests without false confirmation', async ({
  page,
  request,
}) => {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    const password = page.getByLabel('Password', { exact: true });
    await password.focus();
    await page.keyboard.press('Tab');
    const recovery = page.getByRole('link', {
      name: 'Password dimenticata?',
      exact: true,
    });
    await expect(recovery).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/forgot-password');
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.route('**/api/auth/request-password-reset', (route) =>
    route.fulfill({
      status: 429,
      json: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests' },
    }),
  );
  await page
    .getByLabel('Email', { exact: true })
    .fill('unknown@example.invalid');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(
    'Richiesta non riuscita',
  );
  await expect(page.getByRole('status')).not.toContainText('riceverai');
  await page.unroute('**/api/auth/request-password-reset');
  await page.route('**/api/auth/request-password-reset', (route) =>
    route.abort(),
  );
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(
    'Servizio non disponibile',
  );
  await page.unroute('**/api/auth/request-password-reset');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Se l’account esiste, riceverai le istruzioni via email.',
  );
  const inbox = await request.get(`${process.env.MAILPIT_URL}/api/v1/search`, {
    params: { query: 'to:unknown@example.invalid' },
  });
  expect(inbox.ok()).toBe(true);
  expect(
    ((await inbox.json()) as { messages: unknown[] }).messages,
  ).toHaveLength(0);

  for (const path of [
    '/reset-password',
    '/reset-password?error=INVALID_TOKEN',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('status')).toContainText(
      'Richiedi un nuovo collegamento',
    );
    await expect(page.getByLabel('Password', { exact: true })).toBeDisabled();
    await expect(
      page.getByRole('link', {
        name: 'Richiedi un nuovo collegamento',
        exact: true,
      }),
    ).toHaveAttribute('href', '/forgot-password');
  }
  await page.goto(`/reset-password?token=${randomBytes(24).toString('hex')}`);
  await page
    .getByLabel('Password', { exact: true })
    .fill(randomBytes(20).toString('hex'));
  const invalidTokenResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/reset-password' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  const invalidToken = await invalidTokenResponse;
  expect(invalidToken.status()).toBe(400);
  expect(await invalidToken.json()).toMatchObject({ code: 'INVALID_TOKEN' });
  await expect(page.getByRole('status')).toContainText(
    'collegamento potrebbe essere scaduto o già utilizzato',
  );
  const missingToken = await request.post('/api/auth/reset-password', {
    headers: { Origin: origin },
    data: { newPassword: randomBytes(20).toString('hex') },
  });
  expect(missingToken.status()).toBe(400);
  expect(await missingToken.json()).toMatchObject({ code: 'INVALID_TOKEN' });
});

test('anonymous, invalid session and cross-origin requests cannot access protected resources', async ({
  request,
  page,
}) => {
  expect((await request.get('/api/v1/organizations/demo-org-a')).status()).toBe(
    401,
  );
  const session = await request.get('/api/auth/get-session', {
    headers: { Cookie: 'better-auth.session_token=invalid' },
  });
  expect(await session.json()).toBeNull();
  const crossOrigin = await request.post('/api/auth/sign-up/email', {
    headers: { Origin: 'https://other.example.invalid' },
    data: {
      name: 'Test',
      email: 'nobody@example.invalid',
      password: 'not-a-valid-password',
    },
  });
  expect(crossOrigin.status()).toBe(403);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login$/);
});
