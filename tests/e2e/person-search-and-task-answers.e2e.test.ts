import { expect, type Page, test } from '@playwright/test';

import { API_BASE_PATH } from '@/core/config/constants.ts';
import {
  APP_VIEWPORTS,
  openNewClinic,
  seedData,
  type SeedRequests,
  seedRequests,
} from '@/tests/utils/e2e-app.ts';
import { navigateInApp } from '@/tests/utils/e2e-auth.ts';
import { byTestId } from '@/tests/utils/e2e-hybrid.ts';
import {
  createSessionViaEmailCode,
  verifyDatabaseConnection,
} from '@/tests/utils/e2e-session.ts';

/**
 * Two promises that only real key presses and a real server prove
 * (fix-uploads-search-and-task-answers):
 *
 * - ↵ pressed while a person search is on its way never picks somebody of the search before; a row
 *   the member moved to with the arrow keys is their choice. Unit tests dispatch events from
 *   script, where the browser's microtask timing between two handlers does not show.
 * - An answer that opens a form ("Booked a visit") leaves its task open until the form is saved,
 *   and closes it at once when the visit is already booked.
 */

test.beforeEach(async () => {
  test.skip(
    !(await verifyDatabaseConnection()),
    'DATABASE_URL must reach clinozy-be Postgres (auth.mail_outbox)',
  );
});

/** The owner's own requests, for the records the seed does not make. */
async function ownerRequests(page: Page, email: string): Promise<SeedRequests> {
  const { accessToken } = await createSessionViaEmailCode(page.request, email);
  return seedRequests(page.request, accessToken);
}

/** Adds a person and answers their contact id. */
async function person(api: SeedRequests, first: string, last: string, phone: string) {
  const contact = await seedData<{ id: string }>(
    await api.write('/app/contacts', {
      first_name: first,
      last_name: last,
      phones: [{ phone, is_primary: true }],
    }),
    `contact ${first}`,
  );
  return contact.id;
}

/** Holds back every answer of the person search until `release` is called. */
async function holdSearches(page: Page): Promise<() => void> {
  let release = () => undefined as void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${API_BASE_PATH}/app/contacts?*q=*`, async (route) => {
    await released;
    await route.continue();
  });
  return () => release();
}

test.describe('Person search and task answers on clinozy-be', () => {
  test.use({ viewport: APP_VIEWPORTS.desktop });

  test('↵ waits for the answer to the words typed; a row moved to is picked at once', async ({
    page,
  }) => {
    test.slow();
    const { slug, email } = await openNewClinic(page, { seed: true });
    const api = await ownerRequests(page, email);
    await person(api, 'Meena', 'Kapoor', '+919811100001');
    await person(api, 'Meenakshi', 'Iyer', '+919811100002');
    const search = byTestId(page, 'appointment-form-who-search');
    const card = byTestId(page, 'appointment-form-who-card');

    const typeFirstWords = async () => {
      await page.goto(`/organization/${slug}/appointments/create`);
      await search.pressSequentially('meena');
      await expect(byTestId(page, 'appointment-form-who-hit')).toBeVisible();
      await expect(page.getByTestId('appointment-form-who-hit')).toHaveCount(2);
    };

    await typeFirstWords();
    const release = await holdSearches(page);
    await search.pressSequentially('kshi');
    await search.press('Enter');
    await expect(card).toBeHidden();
    release();
    await expect(card).toContainText('Meenakshi Iyer');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await typeFirstWords();
    const chosen = await page.getByTestId('appointment-form-who-hit').nth(1).innerText();
    await holdSearches(page);
    await search.pressSequentially('k');
    await search.press('ArrowDown');
    await search.press('Enter');
    await expect(card).toBeVisible();
    expect(chosen).toContain(
      (await card.innerText()).split('\n').find((line) => line.startsWith('Meen')),
    );
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('"Booked a visit" closes its task once the visit is saved, or is already booked', async ({
    page,
  }) => {
    test.slow();
    const { slug, email, seed } = await openNewClinic(page, { seed: true });
    const api = await ownerRequests(page, email);
    const taskOf = async (title: string, contactId: string) =>
      (
        await seedData<{ id: string }>(
          await api.write('/app/tasks', {
            title,
            due_at: new Date(Date.now() + 3_600_000).toISOString(),
            owner_role: 'front_desk',
            contact_id: contactId,
          }),
          title,
        )
      ).id;
    const statusOf = async (id: string) => {
      const task = await seedData<{ status: string; result_text: string | null }>(
        await api.read(`/app/tasks/${id}`),
        'task',
      );
      return `${task.status} ${task.result_text ?? ''}`.trim();
    };
    const answer = async (id: string) => {
      await navigateInApp(page, `/organization/${slug}/tasks/${id}`);
      await byTestId(page, 'task-drawer-outcome-bookedVisit').click();
    };

    const rohan = await person(api, 'Rohan', 'Mehta', '+919811100003');
    const open = await taskOf('Call Rohan', rohan);
    await answer(open);
    await expect(page).toHaveURL(/\/appointments\/create\?.*task=/);
    await expect(byTestId(page, 'appointment-form-who-card')).toContainText('Rohan');
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/\/appointments\/create/);
    expect(await statusOf(open)).toBe('open');

    // Asha's visit is booked by the seed: nothing is left to book.
    test.skip(!seed?.appointmentId, 'no slot was left today for the seeded booking');
    const asha = await seedData<{ contact: { id: string } | null }>(
      await api.read(`/app/tasks/${seed?.taskId ?? ''}`),
      'the seeded task',
    );
    const booked = await taskOf('Reply to Asha', asha.contact?.id ?? '');
    await answer(booked);
    await expect.poll(() => statusOf(booked)).toBe('done Booked a visit');
    await expect(page).not.toHaveURL(/\/appointments\/create/);
  });
});
