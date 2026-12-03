import { test, expect, type BrowserContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '@lumio/database';
import { authentication } from '../../apps/web/src/server/auth';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import {
  saveContest,
  saveEdition,
  transitionEdition,
} from '../../apps/web/src/server/competitions';
import { totp } from './helpers';

test('jury invitations require acceptance and calendar UX preserves changes on errors and mobile', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90000);
  const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
  const identities: string[] = [];
  const jurorContext = await browser.newContext();
  let organizationId = '';
  async function account(context: BrowserContext) {
    const email = `jury-e2e-${randomUUID()}@example.invalid`,
      password = randomUUID() + randomUUID();
    const { user } = await authentication().api.signUpEmail({
      body: { name: 'Synthetic jury account', email, password },
    });
    identities.push(user.id);
    await owner.user.update({
      where: { id: user.id },
      data: { emailVerified: true },
    });
    const login = await authentication().api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    const cookies = async (response: Response) =>
      context.addCookies(
        response.headers
          .getSetCookie()
          .map((cookie) => {
            const pair = cookie.split(';')[0],
              separator = pair.indexOf('=');
            return {
              name: pair.slice(0, separator),
              value: pair.slice(separator + 1),
              url: 'http://127.0.0.1:3100',
              httpOnly: true,
              sameSite: 'Lax' as const,
            };
          })
          .filter((cookie) => cookie.value),
      );
    await cookies(login);
    const headers = new Headers({
      cookie: login.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; '),
    });
    const enrollment = await authentication().api.enableTwoFactor({
      headers,
      body: { password },
    });
    if (enrollment.method !== 'totp') throw new Error('TOTP required');
    const verified = await authentication().api.verifyTOTP({
      headers,
      body: { code: totp(enrollment.totpURI) },
      asResponse: true,
    });
    expect(verified.status).toBe(200);
    await cookies(verified);
    return { id: user.id, email, emailVerified: true, twoFactorEnabled: true };
  }
  try {
    const admin = await account(page.context()),
      juror = await account(jurorContext);
    const org = await owner.organization.create({
      data: {
        name: 'Jury E2E',
        slug: `jury-${randomUUID()}`,
        contactEmail: admin.email,
      },
    });
    organizationId = org.id;
    await owner.organizationMembership.create({
      data: { organizationId, userId: admin.id },
    });
    const contest = await saveContest(admin, organizationId, {
      name: 'Jury contest',
      slug: 'jury',
      description: '',
    });
    const referenceTime = Date.now();
    const at = (days: number) =>
      new Date(referenceTime + days * 86400000).toISOString();
    const config = {
      ...emptyEdition('Jury edition E2E', 'jury', '2026'),
      description: 'Synthetic',
      opensAt: at(-2),
      closesAt: at(-1),
      juryAt: at(1),
      awardsAt: at(3),
      regulations: 'Rules',
      privacy: 'Privacy',
      sections: [
        {
          code: 'S',
          name: 'Single',
          type: 'single' as const,
          minImages: 1,
          maxImages: 1,
          feeCents: 0,
          description: '',
          theme: '',
          specificRules: '',
        },
      ],
    };
    const edition = await saveEdition(admin, organizationId, contest.id, {
      configuration: config,
    });
    await transitionEdition(admin, organizationId, contest.id, edition.id, {
      version: 1,
      status: 'published',
    });
    const api = `/api/v1/organizations/${organizationId}/jury/${edition.id}`;
    expect((await request.get(api)).status()).toBe(401);
    expect((await request.get('/api/jury/invitations')).status()).toBe(401);
    expect(
      (
        await page.request.post(api, {
          headers: { Origin: 'https://untrusted.invalid' },
          data: { operation: 'calendar', data: {} },
        })
      ).status(),
    ).toBe(403);
    await page.goto('/organizations');
    const organizationLink = page.locator(
      `a[href="/organizations/${organizationId}#organization-contests"]`,
    );
    await page
      .locator('.organization-card')
      .filter({ has: organizationLink })
      .click({ position: { x: 18, y: 18 } });
    await expect(page).toHaveURL(
      `/organizations/${organizationId}#organization-contests`,
    );
    await page.goBack();
    await organizationLink.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(
      `/organizations/${organizationId}#organization-contests`,
    );
    await page.getByRole('link', { name: 'Jury contest', exact: true }).click();
    await page
      .getByRole('button', { name: 'Calendario e inviti giuria' })
      .click();
    const panel = page.getByRole('region', {
      name: 'Calendario e inviti giuria',
    });
    await expect(
      panel.getByRole('button', { name: 'Salva calendario' }),
    ).toBeEnabled();
    await expect(
      panel.getByRole('button', { name: 'Prepara copie private', exact: true }),
    ).toBeDisabled();
    await expect(panel).toContainText('Occorre prima un manifest congelato');
    expect(
      (
        await page.request.post(api, {
          headers: { Origin: 'http://127.0.0.1:3100' },
          data: {
            operation: 'prepareImages',
            data: { editionVersion: 1, sourceKey: 'client-controlled' },
          },
        })
      ).status(),
    ).toBe(400);
    await expect(
      panel.getByLabel('Inizio votazioni', { exact: true }),
    ).toHaveValue('');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        panel.getByRole('heading', {
          name: 'Cosa succede alla fine delle votazioni?',
        }),
      ).toBeVisible();
      await expect(panel).toContainText(
        'non pubblica automaticamente i risultati',
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await panel.getByLabel('Fuso orario IANA').fill('UTC');
    await panel.getByLabel('Inizio votazioni', { exact: true }).focus();
    // Native date/time inputs have several internal keyboard stops.
    for (let step = 0; step < 12; step++) {
      await page.keyboard.press('Tab');
      if (
        await panel
          .getByLabel('Fine votazioni', { exact: true })
          .evaluate((element) => element === document.activeElement)
      )
        break;
    }
    await expect(
      panel.getByLabel('Fine votazioni', { exact: true }),
    ).toBeFocused();
    await panel
      .getByLabel('Inizio votazioni', { exact: true })
      .fill(at(0).slice(0, 16));
    await panel
      .getByLabel('Fine votazioni', { exact: true })
      .fill(at(1).slice(0, 16));
    let releaseSave!: () => void,
      saveStarted!: () => void,
      saves = 0;
    const saveGate = new Promise<void>((r) => {
      releaseSave = r;
    });
    const started = new Promise<void>((r) => {
      saveStarted = r;
    });
    await page.route(`**${api}`, async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue();
        return;
      }
      saves++;
      saveStarted();
      await saveGate;
      await route.continue();
    });
    await panel
      .getByRole('button', { name: 'Salva calendario' })
      .evaluate((button) => {
        const form = button.closest('form')!;
        form.requestSubmit();
        form.requestSubmit();
      });
    await started;
    await expect(
      panel.getByText('Calendario salvato correttamente.', { exact: true }),
    ).toHaveCount(0);
    await expect(
      panel.getByRole('button', { name: 'Salva calendario' }),
    ).toBeDisabled();
    expect(saves).toBe(1);
    releaseSave();
    await expect(
      panel.getByText('Calendario salvato correttamente.', { exact: true }),
    ).toBeVisible();
    await page.unroute(`**${api}`);
    await expect(panel).toContainText('versione 1');
    await panel
      .getByLabel('Fine votazioni', { exact: true })
      .fill(at(2).slice(0, 16));
    await expect(panel).toContainText('Modifiche non salvate');
    await page.route(`**${api}`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 409,
            json: { message: 'Conflitto calendario di prova' },
          })
        : route.continue(),
    );
    await panel.getByRole('button', { name: 'Salva calendario' }).click();
    await expect(panel.getByRole('alert')).toContainText(
      'Conflitto calendario',
    );
    await expect(panel).toContainText('Modifiche non salvate');
    await expect(
      panel.getByLabel('Fine votazioni', { exact: true }),
    ).toHaveValue(at(2).slice(0, 16));
    await page.unroute(`**${api}`);
    await panel.getByRole('button', { name: 'Salva calendario' }).click();
    await expect(panel).toContainText('versione 2');
    await expect(
      panel.getByText('Modifiche non salvate al calendario.', { exact: true }),
    ).toHaveCount(0);
    expect(
      (await owner.edition.findUniqueOrThrow({ where: { id: edition.id } }))
        .status,
    ).toBe('published');
    await panel.getByLabel('Email dell’account Lumio').fill(juror.email);
    await panel.getByLabel('Single (S)', { exact: true }).check();
    await panel.getByRole('button', { name: 'Crea invito giuria' }).click();
    await expect(
      panel.getByRole('article', { name: `Invito a ${juror.email}` }),
    ).toContainText('In attesa di accettazione');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const invitation = panel.getByRole('article', {
        name: `Invito a ${juror.email}`,
      });
      await invitation.scrollIntoViewIfNeeded();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const text = await invitation
        .locator(':scope > div')
        .first()
        .boundingBox();
      const button = await invitation
        .getByRole('button', { name: `Revoca invito ${juror.email}` })
        .boundingBox();
      expect(text).not.toBeNull();
      expect(button).not.toBeNull();
      expect(
        button!.x >= text!.x + text!.width + 10 ||
          button!.y >= text!.y + text!.height + 10,
      ).toBe(true);
      await page.screenshot({
        path: `test-results/jury-invitations-${width}.png`,
        fullPage: true,
      });
    }
    expect(
      await owner.juryAssignment.count({ where: { editionId: edition.id } }),
    ).toBe(0);
    const jurorPage = await jurorContext.newPage();
    const expiredInvite = await owner.juryInvitation.findFirstOrThrow({
      where: { editionId: edition.id },
    });
    await owner.juryInvitation.update({
      where: { id: expiredInvite.id },
      data: {
        createdAt: new Date(Date.now() - 73 * 3600000),
        expiresAt: new Date(Date.now() - 3600000),
      },
    });
    await page.reload();
    await page
      .getByRole('button', { name: 'Calendario e inviti giuria' })
      .click();
    await expect(
      panel.getByRole('article', { name: `Invito a ${juror.email}` }),
    ).toContainText('Scaduto');
    await jurorPage.goto('/account');
    const inbox = jurorPage.getByRole('region', { name: 'Inviti giuria' });
    await expect(inbox).toContainText('Stato: Scaduto');
    await expect(
      inbox.getByRole('button', {
        name: 'Accetta invito per Jury edition E2E',
      }),
    ).toHaveCount(0);
    await panel.getByLabel('Email dell’account Lumio').fill(juror.email);
    await panel.getByLabel('Single (S)', { exact: true }).check();
    await panel.getByRole('button', { name: 'Crea invito giuria' }).click();
    await expect(
      panel
        .getByRole('article', { name: `Invito a ${juror.email}` })
        .filter({ hasText: 'In attesa di accettazione' }),
    ).toBeVisible();
    await jurorPage.reload();
    await inbox
      .getByRole('button', { name: 'Accetta invito per Jury edition E2E' })
      .click();
    await expect(inbox).toContainText('Stato: Accettato');
    expect(
      await owner.juryAssignment.count({
        where: {
          editionId: edition.id,
          jurorUserId: juror.id,
          revokedAt: null,
        },
      }),
    ).toBe(1);
    expect(
      await owner.organizationMembership.count({
        where: { organizationId, userId: juror.id },
      }),
    ).toBe(0);
    expect((await jurorPage.request.get(api)).status()).toBe(404);
    expect(
      (await jurorPage.request.get('/api/jury/photos/arbitrary')).status(),
    ).toBe(404);
    await page.reload();
    await page
      .getByRole('button', { name: 'Calendario e inviti giuria' })
      .click();
    await expect(panel).toContainText('versione 2');
    page.once('dialog', (dialog) => dialog.accept());
    await page
      .getByRole('button', { name: 'Archivia edizione', exact: true })
      .click();
    await expect(
      page.getByText('Stato: Archiviata', { exact: false }),
    ).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await panel
      .getByRole('button', { name: 'Revoca incarico S', exact: true })
      .click();
    await expect(
      panel.getByRole('button', { name: 'Revoca incarico S', exact: true }),
    ).toHaveCount(0);
    await expect(
      panel.getByRole('button', { name: 'Salva calendario', exact: true }),
    ).toBeDisabled();
    expect(
      (
        await owner.juryCalendar.findUniqueOrThrow({
          where: { editionId: edition.id },
        })
      ).version,
    ).toBe(2);
    page.once('dialog', (dialog) => dialog.accept());
    await panel
      .getByRole('article', { name: `Invito a ${juror.email}` })
      .filter({ hasText: 'Accettato' })
      .getByRole('button', { name: `Revoca invito ${juror.email}` })
      .click();
    await expect(
      panel
        .getByRole('article', { name: `Invito a ${juror.email}` })
        .filter({ hasText: 'Revocato' }),
    ).toBeVisible();
    await jurorPage.reload();
    await expect(inbox).toContainText('Stato: Revocato');
    expect(
      await owner.juryAssignment.count({
        where: { editionId: edition.id, revokedAt: null },
      }),
    ).toBe(0);
    await owner.session.updateMany({
      where: { userId: juror.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (await jurorPage.request.get('/api/jury/invitations')).status(),
    ).toBe(401);
    expect(
      (
        await jurorPage.request.post('/api/jury/invitations', {
          headers: { Origin: 'http://127.0.0.1:3100' },
          data: { invitationId: randomUUID(), version: 1 },
        })
      ).status(),
    ).toBe(401);
  } finally {
    await jurorContext.close();
    if (organizationId) {
      const where = { organizationId };
      await owner.juryAssignment.deleteMany({ where });
      await owner.juryInvitationEvent.deleteMany({ where });
      await owner.juryInvitation.deleteMany({ where });
      await owner.juryCalendar.deleteMany({ where });
      await owner.auditEvent.deleteMany({ where });
      await owner.section.deleteMany({ where });
      await owner.editionRevision.deleteMany({ where });
      await owner.edition.deleteMany({ where });
      await owner.contest.deleteMany({ where });
      await owner.organizationMembership.deleteMany({ where });
      await owner.organization.delete({ where: { id: organizationId } });
    }
    await owner.person.deleteMany({ where: { userId: { in: identities } } });
    await owner.user.deleteMany({ where: { id: { in: identities } } });
    await owner.$disconnect();
  }
});
