import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '@lumio/database';
import { juryAccessFixture } from '../fixtures/jury-access';
import { authentication } from '../../apps/web/src/server/auth';
import { join } from 'node:path';
import { mandates } from '../../apps/web/src/server/competitions/section-mandates';

async function capture(page: Page, name: string) {
  const dir = process.env.LUMIO_SCREENSHOTS;
  if (dir) await page.screenshot({ path: join(dir, name + '.png') });
}

async function publishFromEditor(admin: Page, enabled: boolean) {
  const suffix = randomUUID().slice(0, 8);
  const name = 'Percorso ' + suffix;
  await admin.getByRole('button', { name: 'Nuova edizione' }).click();
  const option = admin.getByRole('checkbox', {
    name: 'Richiedi l’invio definitivo',
  });
  const payment = admin.getByLabel('Modalità pagamento');
  const profile = admin.getByLabel('Tipo di configurazione', { exact: true });
  await expect(option).toBeChecked();
  // Leave the first edition completely untouched from creation to publication.
  if (!enabled) {
    for (const checked of [true, false]) {
      if (!checked) await option.uncheck();
      for (const [selector, restore] of [
        [payment, 'free'],
        [profile, ''],
      ] as const) {
        await selector.selectOption({ index: 1 });
        await expect(option).toHaveCount(0);
        await selector.selectOption(restore);
        await expect(option).toBeChecked({ checked });
      }
    }
  }
  await admin.getByLabel('Nome edizione').fill(name);
  await admin.getByLabel('Slug edizione').fill('percorso-' + suffix);
  await admin.getByLabel('Anno o identificatore').fill(suffix);
  await admin.getByLabel('Descrizione edizione').fill('Concorso di fotografia');
  const today = new Date();
  for (const [label, days] of [
    ['Apertura iscrizioni', -1],
    ['Chiusura iscrizioni', 1],
    ['Data giuria', 2],
    ['Data premiazione', 3],
  ] as const) {
    await admin
      .getByLabel(label)
      .fill(
        new Date(today.getTime() + days * 86400000).toISOString().slice(0, 16),
      );
  }
  await admin
    .getByLabel('Regolamento', { exact: true })
    .fill('Regolamento di prova');
  await admin.getByLabel('Informativa privacy').fill('Privacy di prova');
  await admin.getByRole('checkbox', { name: 'PNG', exact: true }).check();
  await admin.getByRole('button', { name: 'Aggiungi sezione' }).click();
  await admin.getByLabel('Nome sezione').fill('Sezione');
  await admin.getByLabel('Codice sezione', { exact: true }).fill('S');
  const row = admin
    .locator('.edition-row')
    .filter({ has: admin.getByRole('heading', { name }) });
  async function save() {
    await admin.getByRole('button', { name: 'Salva bozza' }).click();
    await expect(admin.locator('#edition-editor')).toHaveCount(0);
    await admin.reload();
    await expect(row).toContainText('Stato: Bozza');
  }
  await save();
  await row.getByRole('button', { name: 'Configura edizione' }).click();
  await expect(option).toBeChecked({ checked: enabled });
  if (!enabled) {
    // Saving a reopened draft without a policy must not opt it in.
    await save();
    await row.getByRole('button', { name: 'Configura edizione' }).click();
    await expect(option).not.toBeChecked();
    // Replace the section in one editor session, keeping every field identical.
    await admin.getByRole('button', { name: 'Rimuovi sezione' }).click();
    await admin.getByRole('button', { name: 'Aggiungi sezione' }).click();
    await admin.getByLabel('Nome sezione').fill('Sezione');
    await admin.getByLabel('Codice sezione', { exact: true }).fill('S');
    await save();
    await row.getByRole('button', { name: 'Configura edizione' }).click();
    await option.check();
    await save();
    await row.getByRole('button', { name: 'Configura edizione' }).click();
    await expect(option).toBeChecked();
    await option.uncheck();
    await save();
    await row.getByRole('button', { name: 'Configura edizione' }).click();
    await expect(option).not.toBeChecked();
  }
  for (const width of [320, 390, 1440]) {
    await admin.setViewportSize({ width, height: 850 });
    await payment.focus();
    await admin.keyboard.press('Tab');
    await expect(option).toBeFocused();
    await expect(option).toHaveAccessibleDescription(
      enabled ? /riceve una ricevuta/ : /non riceve la ricevuta/,
    );
    if (!enabled) {
      await admin.keyboard.press('Space');
      await expect(option).toBeChecked();
      await admin.keyboard.press('Space');
      await expect(option).not.toBeChecked();
    }
    await option.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await expect(option).toBeInViewport({ ratio: 1 });
    expect(
      await admin.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await capture(
      admin,
      'invio-' + (enabled ? 'attivo' : 'disattivato') + '-' + width,
    );
  }
  await admin.getByRole('button', { name: 'Chiudi configurazione' }).click();
  await expect(row).toContainText(
    enabled ? 'Invio definitivo attivo' : 'Invio definitivo disattivato',
  );
  const publish = row.getByRole('button', { name: 'Pubblica edizione' });
  if (!enabled) {
    let warning = '';
    admin.once('dialog', async (dialog) => {
      warning = dialog.message();
      await dialog.dismiss();
    });
    await publish.click();
    expect(warning).toContain('non riceveranno la ricevuta finale');
    await expect(row).toContainText('Stato: Bozza');
  }
  admin.once('dialog', (dialog) => dialog.accept());
  await publish.click();
  await expect(row).toContainText('Stato: Pubblicata');
  return name;
}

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
    await adminPage.goto('/organizations/' + f.org);
    const name = await publishFromEditor(adminPage, true);
    const legacyName = await publishFromEditor(adminPage, false);
    const edition = await f.owner.edition.findFirstOrThrow({
      where: { organizationId: f.org, name },
    });
    const legacy = await f.owner.edition.findFirstOrThrow({
      where: { organizationId: f.org, name: legacyName },
    });
    const revisions = await f.owner.editionRevision.findMany({
      where: { editionId: legacy.id },
      orderBy: { version: 'asc' },
    });
    const history = revisions.map((r) => mandates.parse(r.sectionMandates));
    expect(history[1]).toEqual(history[0]);
    expect(revisions[2].configuration).toEqual(revisions[1].configuration);
    expect(history[2][0].key).not.toBe(history[1][0].key);
    expect(history[2][0].revision).toBe(1);
    expect(history[3]).toEqual(history[2]);
    expect(history[4]).toEqual(history[2]);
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
    await search.getByRole('searchbox').fill(name);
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
    const catalogCard = page.locator('.edition-card').filter({ hasText: name });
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
      .getByRole('button', { name: 'Vai alla conferma finale', exact: true })
      .click();
    expect(
      await f.owner.registrationSubmission.count({ where: { registrationId } }),
    ).toBe(0);
    const consent = page.getByRole('checkbox', {
      name: 'Ho verificato i contenuti salvati e confermo l’invio definitivo.',
    });
    await expect(consent).toBeFocused();
    await capture(page, 'partecipante-conferma');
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
    await page
      .getByText('Riferimento: ' + registrationId)
      .scrollIntoViewIfNeeded();
    await capture(page, 'partecipante-ricevuta');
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
            expect(message.Text).toContain(name);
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
    await page.goto('/editions/' + legacy.id);
    await page
      .getByRole('checkbox', { name: /Accetto il regolamento/ })
      .check();
    await page.getByRole('checkbox', { name: /Ho letto/ }).check();
    await page.getByRole('button', { name: 'Inizia iscrizione' }).click();
    await expect(
      page.getByText(/Questa edizione utilizza la precedente/),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: /Vai alla conferma finale|Invia definitivamente/,
      }),
    ).toHaveCount(0);
    const legacyId = new URL(page.url()).pathname.split('/').at(-1)!;
    expect(
      await f.owner.registrationSubmission.count({
        where: { registrationId: legacyId },
      }),
    ).toBe(0);
    await page
      .getByText(/Questa edizione utilizza la precedente/)
      .scrollIntoViewIfNeeded();
    await capture(page, 'partecipante-senza-invio');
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
