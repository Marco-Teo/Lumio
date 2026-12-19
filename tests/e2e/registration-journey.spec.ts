import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '@lumio/database';
import { juryAccessFixture } from '../fixtures/jury-access';
import { authentication } from '../../apps/web/src/server/auth';
import {
  saveEdition,
  transitionEdition,
} from '../../apps/web/src/server/competitions';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import { freeSubmissionPolicyId } from '../../apps/web/src/lib/registration-submission';

test('one registration travels from browser upload to receipt, email and jury eligibility', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  // The shared fixture supplies an authorized administrator and auxiliary historical
  // jury data. The target edition below has no registration, work or photograph.
  const f = await juryAccessFixture({ processImages: false });
  const adminContext = await browser.newContext();
  let participantId = '';
  try {
    const email = `journey-${randomUUID()}@example.invalid`;
    const password = randomUUID() + randomUUID();
    const { user } = await authentication().api.signUpEmail({
      body: { name: 'Synthetic participant', email, password },
    });
    participantId = user.id;
    await f.owner.user.update({
      where: { id: user.id },
      data: { emailVerified: true },
    });
    const config = {
      ...emptyEdition(
        `Percorso ${randomUUID()}`,
        `journey-${randomUUID()}`,
        '2026',
      ),
      submissionPolicy: { id: freeSubmissionPolicyId },
      description: 'Synthetic vertical journey',
      regulations: 'Rules',
      privacy: 'Privacy',
      opensAt: new Date(Date.now() - 86400000).toISOString(),
      closesAt: new Date(Date.now() + 86400000).toISOString(),
      juryAt: new Date(Date.now() + 172800000).toISOString(),
      awardsAt: new Date(Date.now() + 259200000).toISOString(),
      imageRules: {
        ...emptyEdition('', '', '').imageRules,
        formats: ['png' as const],
      },
      sections: [
        {
          code: 'S',
          name: 'Sezione',
          description: '',
          theme: '',
          type: 'single' as const,
          minImages: 1,
          maxImages: 1,
          feeCents: 0,
          specificRules: '',
        },
      ],
    };
    const edition = await saveEdition(f.admin, f.org, f.edition.contestId, {
      configuration: config,
    });
    await transitionEdition(f.admin, f.org, f.edition.contestId, edition.id, {
      version: 1,
      status: 'published',
    });
    expect(
      await f.owner.registration.count({ where: { editionId: edition.id } }),
    ).toBe(0);
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continua', exact: true }).click();
    await expect(page).toHaveURL('/');
    await page.goto('/editions');
    const search = page.getByRole('search');
    await search.getByRole('searchbox').fill(config.name);
    await search.getByLabel('Iscrizioni').selectOption('chiuse');
    await search.getByRole('button', { name: 'Cerca' }).click();
    await expect(
      page.getByText('Nessuna edizione corrisponde alla ricerca.', {
        exact: false,
      }),
    ).toBeVisible();
    await search.getByLabel('Iscrizioni').selectOption('aperte');
    await search.getByRole('button', { name: 'Cerca' }).click();
    await expect(page).toHaveURL(/stato=aperte/);
    const catalogCard = page
      .locator('.edition-card')
      .filter({ hasText: config.name });
    await catalogCard.getByRole('link', { name: /Scopri/ }).click();
    await page
      .getByRole('checkbox', { name: /Accetto il regolamento/ })
      .check();
    await page.getByRole('checkbox', { name: /Ho letto/ }).check();
    await page.getByRole('button', { name: 'Inizia iscrizione' }).click();
    await expect(page).toHaveURL(/\/registrations\/[a-f0-9-]+$/);
    const path = new URL(page.url()).pathname;
    const registrationId = path.split('/').at(-1)!;
    const form = page.locator('form').filter({
      has: page.getByRole('button', {
        name: 'Salva dati iscrizione',
        exact: true,
      }),
    });
    await form.getByLabel('Nome', { exact: true }).fill('Synthetic');
    await form.getByLabel('Cognome', { exact: true }).fill('Participant');
    await form.getByLabel('Paese').fill('IT');
    await form
      .getByRole('button', { name: 'Salva dati iscrizione', exact: true })
      .click();
    await expect(form.getByRole('status')).toContainText(
      'Dati dell’iscrizione salvati',
    );
    const works = page.getByRole('region', { name: 'Le tue opere' });
    const title = 'Opera del percorso verticale';
    await works.getByLabel('Titolo dell’opera', { exact: true }).fill(title);
    await works
      .getByRole('button', { name: 'Crea opera', exact: true })
      .click();
    const work = works.getByRole('article', { name: title });
    await work
      .getByLabel(`Aggiungi fotografia 1 a ${title}`)
      .setInputFiles('tests/fixtures/contest-cover.png');
    // Real upload/outbox/BullMQ/worker processing; no prepared ready revision.
    await expect(
      work.getByText('Tecnica: superata', { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      page.locator('section').filter({
        has: page.getByRole('heading', {
          name: 'Concludi la tua iscrizione',
          exact: true,
        }),
      }),
    ).toContainText('Opere tecnicamente pronte: 1 su 1');
    expect(
      await f.owner.registrationSubmission.count({ where: { registrationId } }),
    ).toBe(0);
    const entry = await f.owner.entry.findFirstOrThrow({
      where: { registrationId },
    });
    await adminContext.addCookies(
      f.admin.cookie.split('; ').map((pair) => {
        const at = pair.indexOf('=');
        return {
          name: pair.slice(0, at),
          value: pair.slice(at + 1),
          url: 'http://127.0.0.1:3100',
        };
      }),
    );
    const adminPage = await adminContext.newPage();
    await adminPage.goto(
      `/organizations/${f.org}/editions/${edition.id}/works`,
    );
    const review = adminPage.locator('article').filter({
      has: adminPage.getByRole('heading', { name: title, exact: true }),
    });
    await review
      .getByRole('combobox', { name: 'Esito', exact: true })
      .selectOption('admitted');
    await review
      .getByRole('button', { name: 'Salva decisione', exact: true })
      .click();
    await expect(
      adminPage.getByRole('status').filter({ hasText: 'Decisione salvata' }),
    ).toBeVisible();
    await expect(review).toContainText('iscrizione non ancora inviata');
    // The edition is still open: do not bypass the deadline to freeze in browser.
    // Closed-window freezing and submission/lock overlap are covered separately
    // by tests/integration/jury-submission.test.ts. This is logical eligibility.
    const candidate = () =>
      f.owner.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.user_id', ${f.admin.id}, true), set_config('app.organization_id', ${f.org}, true)`;
        const rows = await tx.$queryRaw<
          { candidate: unknown }[]
        >`SELECT public.jury_work_candidate(${f.org}, ${edition.id}, ${entry.id}) AS candidate`;
        return rows[0].candidate;
      });
    expect(await candidate()).toBeNull();
    await page.reload();
    await page
      .getByRole('button', { name: 'Conferma e invia iscrizione', exact: true })
      .click();
    const consent = page.getByRole('checkbox', {
      name: 'Ho verificato i contenuti salvati e confermo l’invio definitivo.',
    });
    await expect(consent).toBeFocused();
    await consent.check();
    await page
      .getByRole('button', { name: 'Invia definitivamente', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(`Riferimento: ${registrationId}`),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel('Nome', { exact: true })).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Salva dati iscrizione' }),
    ).toHaveCount(0);
    await expect(works.locator('input[type="file"]:enabled')).toHaveCount(0);
    expect(
      await f.owner.registrationSubmission.count({ where: { registrationId } }),
    ).toBe(1);
    const receipt = await f.owner.registrationSubmission.findUniqueOrThrow({
      where: { registrationId },
    });
    expect(
      await f.owner.registrationEvent.count({
        where: { registrationId, action: 'registration.submitted' },
      }),
    ).toBe(1);
    expect(
      await f.owner.outboxEvent.count({
        where: { registrationId, type: 'registration.submission-confirmed' },
      }),
    ).toBe(1);
    await expect
      .poll(
        async () => {
          const response = await request.get(
            `${process.env.MAILPIT_URL}/api/v1/search`,
            { params: { query: `to:${email}` } },
          );
          expect(response.status()).toBe(200);
          const inbox = (await response.json()) as {
            messages: { ID: string; Subject: string }[];
          };
          for (const summary of inbox.messages) {
            if (
              summary.Subject !== 'Lumio — iscrizione definitivamente inviata'
            )
              continue;
            const detail = await request.get(
              `${process.env.MAILPIT_URL}/api/v1/message/${summary.ID}`,
            );
            expect(detail.status()).toBe(200);
            const message = (await detail.json()) as {
              Text: string;
              To: { Address: string }[];
              Attachments: unknown[];
            };
            if (!message.Text.includes(registrationId)) continue;
            expect(message.To.map((to) => to.Address)).toEqual([email]);
            expect(message.Attachments).toHaveLength(0);
            expect(message.Text).toContain(config.name);
            const contest = await f.owner.contest.findUniqueOrThrow({
              where: { id: edition.contestId },
            });
            expect(message.Text).toContain(contest.name);
            expect(message.Text).toContain('Europe/Rome');
            expect(message.Text).toContain(
              new Intl.DateTimeFormat('it-IT', {
                dateStyle: 'long',
                timeStyle: 'long',
                timeZone: 'Europe/Rome',
              }).format(receipt.submittedAt),
            );
            expect(message.Text).toContain('decisione separata');
            expect(message.Text).toContain(`http://127.0.0.1:3100${path}`);
            expect(message.Text).not.toMatch(/contentToken|[?&]token=|<img/i);
            return true;
          }
          return false;
        },
        { timeout: 20000 },
      )
      .toBe(true);
    await adminPage.reload();
    await expect(review).toContainText('iscrizione inviata');
    expect(await candidate()).not.toBeNull();
    const anonymous = await browser.newContext();
    try {
      expect(
        (
          await anonymous.request.get(
            `/api/registrations/${registrationId}/submission`,
          )
        ).status(),
      ).toBe(401);
    } finally {
      await anonymous.close();
    }
  } finally {
    await adminContext.close();
    await f.owner.registrationSubmission.deleteMany({
      where: { organizationId: f.org },
    });
    await f.owner.registrationEvent.deleteMany({
      where: { organizationId: f.org },
    });
    await f.owner.outboxEvent.deleteMany({ where: { organizationId: f.org } });
    await f.cleanup();
    const owner = createDatabase(process.env.MIGRATION_DATABASE_URL!);
    try {
      if (participantId) {
        await owner.person.deleteMany({ where: { userId: participantId } });
        await owner.user.deleteMany({ where: { id: participantId } });
      }
    } finally {
      await owner.$disconnect();
    }
  }
});
