import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createDatabase } from '@lumio/database';
import { readMedia, writeImmutable } from '@lumio/media/storage';
import { juryAccessFixture, requestHeaders } from '../fixtures/jury-access';
import { authentication } from '../../apps/web/src/server/auth';
import {
  saveEdition,
  transitionEdition,
} from '../../apps/web/src/server/competitions';
import { emptyEdition } from '../../apps/web/src/lib/competitions';
import { freeSubmissionPolicyId } from '../../apps/web/src/lib/registration-submission';
import { emptyProfile } from '../../apps/web/src/lib/participants';
import {
  startRegistration,
  saveRegistrationProfile,
} from '../../apps/web/src/server/participants';
import { createEntry, updateEntry } from '../../apps/web/src/server/entries';
import { processPhotoEvent } from '../../apps/worker/src/photos';

async function fixture(context: BrowserContext) {
  let cookie = '';
  const f = await juryAccessFixture({
    processImages: false,
    participantSession: true,
    beforeFreeze: async (value) => {
      cookie = value.participantCookie!;
    },
  });
  const session = await authentication().api.getSession({
    headers: requestHeaders(cookie),
  });
  if (!session) throw Error('Missing synthetic session');
  const actor = session.user;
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
  const worker = createDatabase(process.env.WORKER_DATABASE_URL!);
  const source = await f.owner.photoRevision.findFirstOrThrow({
    where: { registrationId: f.registration.id },
  });
  const setup = async ({
    policy = true,
    complete = true,
    profileComplete = true,
    status = 'ready',
  }: {
    policy?: boolean;
    complete?: boolean;
    profileComplete?: boolean;
    status?: 'ready' | 'pending' | 'rejected' | 'failed';
  } = {}) => {
    const config = {
      ...emptyEdition('Invio gratuito', `submit-${randomUUID()}`, '2026'),
      ...(policy ? { submissionPolicy: { id: freeSubmissionPolicyId } } : {}),
      imageRules: {
        ...emptyEdition('', '', '').imageRules,
        formats: ['png' as const],
      },
      description: 'Synthetic submission UI',
      regulations: 'Rules',
      privacy: 'Privacy',
      opensAt: new Date(Date.now() - 86400000).toISOString(),
      closesAt: new Date(Date.now() + 86400000).toISOString(),
      juryAt: new Date(Date.now() + 172800000).toISOString(),
      awardsAt: new Date(Date.now() + 259200000).toISOString(),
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
    const registration = await startRegistration(actor, edition.id, {
      editionVersion: 1,
      acceptRegulations: true,
      acknowledgePrivacy: true,
    });
    await saveRegistrationProfile(actor, registration.id, {
      version: registration.version,
      profile: {
        ...emptyProfile,
        firstName: profileComplete ? 'Synthetic' : '',
        lastName: 'Participant',
        country: 'IT',
      },
    });
    const created = await createEntry(actor, registration.id, {
      title: 'Opera sintetica',
      sectionCode: 'S',
    });
    const entry = await f.owner.entry.findUniqueOrThrow({
      where: { id: created.id },
    });
    let revisionId = '';
    if (complete) {
      revisionId = randomUUID();
      const photo = await f.owner.photo.create({
        data: {
          organizationId: f.org,
          registrationId: registration.id,
          entryId: entry.id,
          position: 1,
          currentRevision: 1,
        },
      });
      const key = `${f.org}/original/${revisionId}`;
      await writeImmutable(key, await readMedia(source.storageKey));
      await f.owner.photoRevision.create({
        data: {
          id: revisionId,
          organizationId: f.org,
          registrationId: registration.id,
          photoId: photo.id,
          number: 1,
          bytes: source.bytes,
          sha256: source.sha256,
          rules: config.imageRules,
          storageKey: key,
        },
      });
      await f.owner.photoProcessing.create({
        data: {
          revisionId,
          organizationId: f.org,
          registrationId: registration.id,
          status: status === 'ready' ? 'pending' : status,
        },
      });
      if (status === 'ready')
        await worker.$transaction((tx) =>
          processPhotoEvent(tx, f.org, revisionId),
        );
    }
    return {
      registration,
      edition,
      entry,
      revisionId,
      path: `/registrations/${registration.id}`,
    };
  };
  return {
    ...f,
    actor,
    setup,
    worker,
    cleanup: async () => {
      await worker.$disconnect();
      await f.owner.registrationSubmission.deleteMany({
        where: { organizationId: f.org },
      });
      await f.owner.registrationEvent.deleteMany({
        where: { organizationId: f.org },
      });
      await f.cleanup();
    },
  };
}
const panel = (page: Page) =>
  page.getByRole('region', { name: 'Concludi la tua iscrizione' });
async function confirm(page: Page) {
  await page
    .getByRole('button', { name: 'Conferma e invia iscrizione', exact: true })
    .click();
  const consent = page.getByRole('checkbox', {
    name: 'Ho verificato i contenuti salvati e confermo l’invio definitivo.',
  });
  await expect(consent).toBeFocused();
  await consent.press('Space');
}

test('submission UI is intentional, idempotent, responsive and read-only after server confirmation', async ({
  page,
  context,
  request,
}) => {
  const f = await fixture(context);
  try {
    const item = await f.setup();
    await page.goto(item.path);
    const headings = await page.locator('h2').allTextContents();
    expect(headings.indexOf('Le tue opere')).toBeLessThan(
      headings.indexOf('Esiti delle opere'),
    );
    expect(headings.indexOf('Esiti delle opere')).toBeLessThan(
      headings.indexOf('Concludi la tua iscrizione'),
    );
    expect(headings.indexOf('Concludi la tua iscrizione')).toBeLessThan(
      headings.indexOf('Documenti dell’iscrizione'),
    );
    await expect(panel(page)).toContainText(
      'Opere tecnicamente pronte: 1 su 1',
    );
    await expect(
      panel(page).getByText(
        'Dopo l’invio definitivo non potrai più modificare i dati e le fotografie di questa iscrizione.',
      ),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Vai alla conclusione' }).focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'Concludi la tua iscrizione' }),
    ).toBeFocused();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(panel(page)).toContainText(
        'Opere tecnicamente pronte: 1 su 1',
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await page
      .getByRole('button', { name: 'Conferma e invia iscrizione', exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('checkbox', { name: /Ho verificato/ }),
    ).toBeFocused();
    await expect(
      page.getByRole('button', { name: 'Invia definitivamente', exact: true }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await expect(
      page.getByRole('button', {
        name: 'Conferma e invia iscrizione',
        exact: true,
      }),
    ).toBeFocused();
    let posts = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      `**/api/registrations/${item.registration.id}/submission`,
      async (route) => {
        if (route.request().method() !== 'POST') {
          await route.continue();
          return;
        }
        posts++;
        const response = await route.fetch();
        await gate;
        await route.fulfill({ response });
      },
    );
    await confirm(page);
    await page
      .getByRole('button', { name: 'Invia definitivamente', exact: true })
      .dblclick({ force: true });
    await expect(
      page.getByRole('button', { name: 'Invio in corso…', exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toHaveCount(0);
    await expect.poll(() => posts).toBe(1);
    release();
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(`Riferimento: ${item.registration.id}`),
    ).toBeVisible();
    await expect
      .poll(
        async () => {
          const response = await request.get(
            `${process.env.MAILPIT_URL}/api/v1/search`,
            {
              params: { query: `to:${f.actor.email}` },
            },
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
            const message = (await detail.json()) as { Text: string };
            if (!message.Text.includes(item.registration.id)) continue;
            expect(message.Text).toContain('Europe/Rome');
            expect(message.Text).toContain('decisione separata');
            expect(message.Text).toContain(`http://127.0.0.1:3100${item.path}`);
            expect(message.Text).not.toContain('contentToken');
            return true;
          }
          return false;
        },
        { timeout: 15000 },
      )
      .toBe(true);
    await expect(
      page.getByRole('button', { name: 'Salva dati iscrizione' }),
    ).toHaveCount(0);
    await expect(page.getByLabel('Nome', { exact: true })).toBeDisabled();
    expect(
      await f.owner.registrationSubmission.count({
        where: { registrationId: item.registration.id },
      }),
    ).toBe(1);
    expect(
      await f.owner.registrationEvent.count({
        where: {
          registrationId: item.registration.id,
          action: 'registration.submitted',
        },
      }),
    ).toBe(1);
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Il tuo profilo', exact: true }),
    ).toHaveAttribute('href', '/account/profile');
  } finally {
    await f.cleanup();
  }
});

test('submission UI handles network failure, stale token and a lost successful response without false success', async ({
  page,
  context,
}) => {
  const f = await fixture(context);
  try {
    const item = await f.setup();
    await page.goto(item.path);
    const url = `**/api/registrations/${item.registration.id}/submission`;
    await page.route(url, async (route) => {
      if (route.request().method() === 'POST') await route.abort('failed');
      else await route.continue();
    });
    await confirm(page);
    await page
      .getByRole('button', { name: 'Invia definitivamente', exact: true })
      .click();
    await expect(panel(page).getByRole('alert')).toContainText(
      'Verifica lo stato',
    );
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel('Nome', { exact: true })).toHaveValue(
      'Synthetic',
    );
    await page.unroute(url);
    await page.route(url, async (route) => {
      if (route.request().method() === 'POST') {
        await updateEntry(f.actor, item.registration.id, item.entry.id, {
          version: item.entry.version,
          title: 'Titolo aggiornato altrove',
          active: true,
        });
      }
      await route.continue();
    });
    await confirm(page);
    await page
      .getByRole('button', { name: 'Invia definitivamente', exact: true })
      .click();
    await expect(panel(page).getByRole('alert')).toContainText('riepilogo');
    await expect(panel(page)).toContainText('Titolo aggiornato altrove');
    expect(
      await f.owner.registrationSubmission.count({
        where: { registrationId: item.registration.id },
      }),
    ).toBe(0);
    await page.unroute(url);
    await page.route(url, async (route) => {
      if (route.request().method() === 'POST') {
        await route.fetch();
        await route.abort('failed');
      } else await route.continue();
    });
    await confirm(page);
    await page
      .getByRole('button', { name: 'Invia definitivamente', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Salva dati iscrizione' }),
    ).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Iscrizione inviata', exact: true }),
    ).toBeVisible();
  } finally {
    await f.cleanup();
  }
});

test('submission UI explains incomplete, pending, rejected, closed and legacy registrations', async ({
  page,
  context,
}) => {
  const f = await fixture(context);
  try {
    const incomplete = await f.setup({
      complete: false,
      profileComplete: false,
    });
    await page.goto(incomplete.path);
    await expect(panel(page)).toContainText('Dati personali: da completare');
    await expect(
      page.getByRole('button', {
        name: 'Conferma e invia iscrizione',
        exact: true,
      }),
    ).toHaveCount(0);
    const pending = await f.setup({ status: 'pending' });
    await page.goto(pending.path);
    await expect(panel(page)).toContainText('Verifica tecnica in corso');
    await expect(
      page.getByRole('button', {
        name: 'Conferma e invia iscrizione',
        exact: true,
      }),
    ).toHaveCount(0);
    await f.worker.$transaction((tx) =>
      processPhotoEvent(tx, f.org, pending.revisionId),
    );
    await expect(
      page.getByRole('button', {
        name: 'Conferma e invia iscrizione',
        exact: true,
      }),
    ).toBeEnabled();
    const rejected = await f.setup({ status: 'rejected' });
    await page.goto(rejected.path);
    await expect(panel(page)).toContainText(
      'Fotografia tecnicamente rifiutata',
    );
    await expect(
      page.getByRole('button', {
        name: 'Conferma e invia iscrizione',
        exact: true,
      }),
    ).toHaveCount(0);
    const failed = await f.setup({ status: 'failed' });
    await page.goto(failed.path);
    await expect(page.locator('.photo-card')).toContainText(
      'Elaborazione non riuscita.',
    );
    await expect(
      panel(page).getByRole('button', { name: 'Conferma e invia iscrizione' }),
    ).toHaveCount(0);
    const closed = await f.setup();
    await transitionEdition(
      f.admin,
      f.org,
      f.edition.contestId,
      closed.edition.id,
      { version: 1, status: 'archived' },
    );
    await page.goto(closed.path);
    await expect(
      page.getByRole('button', {
        name: 'Conferma e invia iscrizione',
        exact: true,
      }),
    ).toHaveCount(0);
    const legacy = await f.setup({ policy: false });
    await page.goto(legacy.path);
    await expect(panel(page)).toContainText(
      'Questa edizione utilizza la precedente',
    );
    await expect(panel(page)).toContainText('definitivo non');
    await expect(
      panel(page).getByRole('heading', { name: 'Prima di inviare' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: /La tua bozza/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', {
        name: 'Conferma e invia iscrizione',
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Salva dati iscrizione' }),
    ).toBeVisible();
  } finally {
    await f.cleanup();
  }
});
