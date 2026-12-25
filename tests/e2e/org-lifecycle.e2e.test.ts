import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import {
  authenticateViaEmailCodeAndLand,
  createTeamOrgAndOpenToday,
  navigateInApp,
  registerNewUserAndGoToToday,
} from '@/tests/utils/e2e-auth.ts';
import { byTestId, openAccountMenu, openSettingsHash } from '@/tests/utils/e2e-hybrid.ts';
import {
  createSessionViaEmailCode,
  pollInvitationTokenFromMailOutbox,
  pollVerificationCodeFromMailOutbox,
  uniqueE2eEmail,
  verifyDatabaseConnection,
} from '@/tests/utils/e2e-session.ts';
import { bearerHeaders, grantInvitableSeats } from '@/tests/utils/e2e-tenancy.ts';
import { echoedInvitationToken } from '@/tests/utils/e2e-verification-code.ts';

const HOST = 'http://localhost:3000';
const API = `${HOST}/api/v1`;

/**
 * Invites `email` through the Users room's "New user" — the members surface (D17) — and answers
 * its roster row and `accept`, which joins the clinic as the invitee over the API. The add-member
 * answer carries the invitation id, and the raw token where clinozy-be echoes it; elsewhere the
 * token is read from the email.
 */
async function inviteFromUsersRoom(
  page: Page,
  { slug, email }: { slug: string; email: string },
): Promise<{ row: Locator; accept: (invitee: APIRequestContext) => Promise<void> }> {
  await navigateInApp(page, `/organization/${slug}/users/create`);
  await expect(page.getByTestId('user-drawer')).toBeVisible({ timeout: 10_000 });
  await byTestId(page, 'user-drawer-email').fill(email);
  const invite = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().includes('/tenancy/organization/memberships'),
    { timeout: 15_000 },
  );
  await byTestId(page, 'user-drawer-save').click();
  const invited = await invite;
  expect(invited.status()).toBe(200);
  const row = page.getByTestId('users-team-table-row').filter({ hasText: email });
  await expect(row).toHaveCount(1, { timeout: 15_000 });

  const { data } = (await invited.json()) as { data: { invitation: { id: string } } };
  const token =
    (await echoedInvitationToken(invited)) ??
    (await pollInvitationTokenFromMailOutbox(email));
  return {
    row,
    accept: async (inviteeApi) => {
      const invitee = await createSessionViaEmailCode(inviteeApi, email);
      const accept = await inviteeApi.post(
        `${API}/tenancy/membership-invitations/${data.invitation.id}/accept`,
        {
          // An accept is a write that requires its idempotency key (the `I` column of
          // docs/routes.txt); without one clinozy-be answers 422.
          headers: bearerHeaders(invitee.accessToken, true),
          data: { token },
        },
      );
      expect(accept.ok(), `accept failed: ${accept.status()}`).toBe(true);
    },
  };
}

/**
 * Runs `act`, which clinozy-be answers with "confirm it's you", and passes that box with the
 * emailed code — the one check every account has. The code to enter is the one sent after `act`.
 */
async function withStepUp(
  page: Page,
  email: string,
  act: () => Promise<void>,
): Promise<void> {
  const signInCode = await pollVerificationCodeFromMailOutbox(email);
  await act();
  await expect(page.getByTestId('step-up-sent-to')).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() => pollVerificationCodeFromMailOutbox(email), { timeout: 20_000 })
    .not.toBe(signInCode);
  await page
    .getByTestId('step-up-code')
    .fill(await pollVerificationCodeFromMailOutbox(email));
  await page.getByTestId('step-up-submit').click();
}

/**
 * Organization lifecycle edges beyond create/switch: rename, member role
 * change, and member removal — none had an E2E pin.
 */
test.describe('Organization lifecycle — rename, role change, removal', () => {
  test.beforeEach(async () => {
    test.skip(
      !(await verifyDatabaseConnection()),
      'DATABASE_URL must reach clinozy-be Postgres (auth.mail_outbox)',
    );
  });

  test('renaming the organization updates the switcher without a slug change', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await registerNewUserAndGoToToday(page);
    const { slug } = await createTeamOrgAndOpenToday(page);

    // The switcher is what this test reads the new name from: the Account menu's
    // "Switch clinic" row, which names the active workspace once there are two.
    await openAccountMenu(page);
    const switcher = page.getByTestId('organization-switcher-trigger');
    const switcherShown = await switcher
      .waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    test.skip(!switcherShown, 'one workspace only — the Account menu shows no switcher');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('account-menu')).toHaveCount(0);

    await openSettingsHash(page, 'organization', 'general');
    await expect(page.getByTestId('settings-section-org-general')).toBeVisible({
      timeout: 10_000,
    });

    const renamed = `Renamed ${slug.slice(-5)}`;
    await page.getByTestId('org-name').fill(renamed);
    await page.getByTestId('org-general-save').click();

    // The slug is immutable from this panel; the URL must keep it.
    await expect(page).toHaveURL(new RegExp(`/organization/${slug}/`));
    // Leave once the save has landed — an Escape while it is in flight meets the
    // form still dirty and asks "Discard unsaved changes?".
    await expect(
      page.getByTestId('app-toast').filter({ hasText: 'Organization updated' }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('org-general-save')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-modal')).toHaveCount(0);
    await openAccountMenu(page);
    await expect(page.getByTestId('organization-switcher-trigger')).toContainText(
      renamed,
      {
        timeout: 15_000,
      },
    );
  });

  test('an active organization cannot be talked into its own suspended page', async ({
    page,
  }) => {
    // Regression: `…/suspended` sits outside `requireOrgStatus` so a suspended
    // organization can render its blocked state without redirect-looping. That
    // exemption used to mean unguarded in BOTH directions — typing the URL told
    // the owner of a demonstrably active organization that it was suspended,
    // while every room one click away treated it as Active.
    test.setTimeout(150_000);
    await registerNewUserAndGoToToday(page);
    const { slug } = await createTeamOrgAndOpenToday(page);

    await page.goto(`/organization/${slug}/suspended`);

    // Sent back to the clinic's home, which lands its owner on Today.
    await expect(page).toHaveURL(new RegExp(`/organization/${slug}/today`), {
      timeout: 15_000,
    });
    await expect(page.getByTestId('today-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('suspended-page')).toHaveCount(0);
  });

  test('an invited member can be promoted and then removed by the owner', async ({
    page,
    playwright,
  }) => {
    test.setTimeout(180_000);
    const inviteeEmail = uniqueE2eEmail('lifecycle-invitee');
    let inviteeApi: APIRequestContext | undefined;

    try {
      await registerNewUserAndGoToToday(page);
      const { slug } = await createTeamOrgAndOpenToday(page);
      // A new clinic's Free plan holds only the owner's seat: give it room to invite.
      await grantInvitableSeats(slug);

      const invited = await inviteFromUsersRoom(page, { slug, email: inviteeEmail });
      inviteeApi = await playwright.request.newContext({ baseURL: HOST });
      await invited.accept(inviteeApi);

      // Owner promotes the member to Admin from their drawer — on the roster read after the
      // accept. A remount alone keeps the cached roster while it is fresh, and a drawer opened
      // on the invitee's row saves with its old `updated_at`: clinozy-be refuses that as
      // `record_changed` (the stale-save guard), so the page loads the roster again.
      const row = invited.row;
      await page.reload();
      await expect(row).toHaveCount(1, { timeout: 15_000 });
      await expect(row).not.toContainText(/invited/i, { timeout: 15_000 });
      await row.click();
      await expect(page.getByTestId('user-drawer')).toBeVisible({ timeout: 10_000 });
      await page
        .locator('[data-testid^="user-drawer-roles-"]')
        .filter({ hasText: /^Admin$/ })
        .first()
        .click();
      await byTestId(page, 'user-drawer-save').click();
      await expect(row).toContainText(/admin/i, { timeout: 15_000 });

      // And removes them; the row leaves at once (the write runs after Undo).
      await row.getByRole('button', { name: 'Delete' }).click();
      // Removal always routes through the shared reason confirm.
      await byTestId(page, 'confirm-reason-not-needed').click();
      await page.getByTestId('confirm-accept').click({ timeout: 10_000 });
      await expect(row).toHaveCount(0, { timeout: 15_000 });
    } finally {
      await inviteeApi?.dispose();
    }
  });

  test('the owner hands the clinic to a member, then has nothing left to hand over', async ({
    page,
    playwright,
  }) => {
    test.setTimeout(180_000);
    const memberEmail = uniqueE2eEmail('lifecycle-heir');
    const inviteeApi = await playwright.request.newContext({ baseURL: HOST });
    try {
      const { email } = await authenticateViaEmailCodeAndLand(page);
      const { slug, name } = await createTeamOrgAndOpenToday(page);
      await grantInvitableSeats(slug);
      const invited = await inviteFromUsersRoom(page, { slug, email: memberEmail });
      await invited.accept(inviteeApi);

      await page.goto(`/organization/${slug}/today#settings/organization/general`);
      const transfer = page.getByTestId('org-transfer');
      await transfer.getByRole('radio').filter({ hasText: memberEmail }).click();
      await page.getByTestId('org-transfer-open').click();
      await expect(page.getByTestId('org-transfer-confirm')).toBeDisabled();
      await page.getByTestId('org-transfer-typed').fill(name);
      await withStepUp(page, email, () =>
        page.getByTestId('org-transfer-confirm').click(),
      );

      // An Admin now: both owner-only cards leave the open page, which stays usable.
      await expect(transfer).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByTestId('org-delete')).toHaveCount(0);
      await expect(page.getByTestId('org-name')).toBeEnabled();
    } finally {
      await inviteeApi.dispose();
    }
  });

  test('the owner deletes the clinic and lands outside it', async ({ page }) => {
    test.setTimeout(150_000);
    const { email } = await authenticateViaEmailCodeAndLand(page);
    const { slug, name } = await createTeamOrgAndOpenToday(page);

    await openSettingsHash(page, 'organization', 'general');
    await page.getByTestId('org-delete-open').click();
    await expect(page.getByTestId('org-delete-confirm')).toBeDisabled();
    await page.getByTestId('org-delete-typed').fill(name);
    await withStepUp(page, email, () => page.getByTestId('org-delete-confirm').click());

    await expect(page).not.toHaveURL((url) => url.pathname.split('/')[2] === slug, {
      timeout: 20_000,
    });
    // Gone for good: its address no longer opens it.
    await page.goto(`/organization/${slug}/today`);
    await expect(page.getByTestId('today-page')).toHaveCount(0);
  });
});
