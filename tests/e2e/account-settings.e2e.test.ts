import { expect, test } from '@playwright/test';

import {
  authenticateViaEmailCodeAndLand,
  registerNewUserAndGoToToday,
} from '@/tests/utils/e2e-auth.ts';
import {
  openAccountMenu,
  openNotificationCenter,
  openSettingsHash,
} from '@/tests/utils/e2e-hybrid.ts';
import { verifyDatabaseConnection } from '@/tests/utils/e2e-session.ts';

/**
 * Account settings + header UX for a signed-in account: profile edit with its
 * confirm dialog, the sessions and notifications sections, the danger-zone
 * delete confirmation, and the notification center popover. These are account
 * surfaces — the same in any workspace — so a plain registration is enough.
 */

test.describe('Account settings', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      !(await verifyDatabaseConnection()),
      'DATABASE_URL must reach clinozy-be Postgres (mail_outbox)',
    );
    await registerNewUserAndGoToToday(page);
  });

  test(
    'profile section renders the form and saves through the confirm dialog',
    { tag: '@smoke' },
    async ({ page }) => {
      await openSettingsHash(page, 'account', 'profile');
      await expect(page.getByTestId('settings-section-profile')).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByTestId('profile-form')).toBeVisible();
      // a11y guard: the name field is labelled.
      await expect(page.getByLabel('Name')).toBeVisible();

      // Editing makes the form dirty; submit opens the confirm dialog.
      await page.getByTestId('profile-name').fill('Ada Lovelace');
      await page.getByTestId('profile-submit').click();
      await expect(page.getByTestId('profile-confirm-save')).toBeVisible();

      await page.getByTestId('profile-confirm-save').click();
      // Dialog closes and the form remains usable (no crash).
      await expect(page.getByTestId('profile-confirm-save')).toHaveCount(0);
      await expect(page.getByTestId('profile-form')).toBeVisible();
    },
  );

  test('profile edit can be cancelled at the confirm step', async ({ page }) => {
    await openSettingsHash(page, 'account', 'profile');
    await expect(page.getByTestId('profile-form')).toBeVisible({ timeout: 15000 });

    await page.getByTestId('profile-name').fill('Temporary Name');
    await page.getByTestId('profile-submit').click();
    await expect(page.getByTestId('profile-confirm-cancel')).toBeVisible();

    await page.getByTestId('profile-confirm-cancel').click();
    await expect(page.getByTestId('profile-confirm-cancel')).toHaveCount(0);
  });

  test('sessions section renders the active-session surface', async ({ page }) => {
    await openSettingsHash(page, 'account', 'sessions');
    await expect(page.getByTestId('settings-account-sessions')).toBeVisible({
      timeout: 15000,
    });
  });

  test('notifications section renders the delivery preferences', async ({ page }) => {
    await openSettingsHash(page, 'account', 'notifications');
    await expect(page.getByTestId('settings-section-notifications')).toBeVisible({
      timeout: 15000,
    });
  });

  test('danger zone opens the delete-account confirmation and can cancel it', async ({
    page,
  }) => {
    await openSettingsHash(page, 'account', 'account');
    await expect(page.getByTestId('settings-section-account')).toBeVisible({
      timeout: 15000,
    });

    await expect(page.getByTestId('account-delete')).toBeVisible();
    await page.getByTestId('account-delete').click();
    await expect(page.getByTestId('account-delete-confirm')).toBeVisible();

    // Cancel — never actually delete in an E2E run.
    await page.getByTestId('account-delete-cancel').click();
    await expect(page.getByTestId('account-delete-confirm')).toHaveCount(0);
  });

  test('deleting the account asks to confirm it’s you first, never a bare refusal', async ({
    page,
  }) => {
    // clinozy-be gates the delete behind a recent step-up, which a sign-in does not open.
    await openSettingsHash(page, 'account', 'account');
    await page.getByTestId('account-delete').click({ timeout: 15_000 });
    await page.getByTestId('account-delete-confirm').click();

    await expect(page.getByTestId('step-up-dialog')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('dialog', { name: 'Confirm it’s you' })).toBeVisible();
    await expect(page.getByTestId('step-up-code')).toBeVisible();

    // Back out — never actually delete in an E2E run. The session is untouched.
    await page.getByTestId('step-up-dialog-dismiss').click();
    await expect(page.getByTestId('step-up-dialog')).toHaveCount(0);
    await expect(page.getByTestId('settings-section-account')).toBeVisible();
  });

  test('the Account menu opens the notification center', async ({ page }) => {
    // The section bar has no bell: Notifications is a row of the Account menu.
    await openAccountMenu(page);
    // a11y guard: the row is a labelled menu item.
    await expect(page.getByRole('menuitem', { name: /notifications/i })).toBeVisible();
    await page.getByTestId('account-menu-notifications').click();
    // The center opens; a fresh account shows the empty inbox state inside it.
    await expect(page.getByTestId('notification-popover')).toBeVisible();
  });

  test('profile submit is disabled on a pristine form and enables after an edit', async ({
    page,
  }) => {
    await openSettingsHash(page, 'account', 'profile');
    await expect(page.getByTestId('profile-form')).toBeVisible({ timeout: 15000 });

    // No changes yet → the save button is gated by isDirty.
    await expect(page.getByTestId('profile-submit')).toBeDisabled();
    await page.getByTestId('profile-name').fill('Grace Hopper E2E');
    await expect(page.getByTestId('profile-submit')).toBeEnabled();
  });

  test('editing profile opens an accessible save-confirmation alertdialog', async ({
    page,
  }) => {
    await openSettingsHash(page, 'account', 'profile');
    await expect(page.getByTestId('profile-form')).toBeVisible({ timeout: 15000 });

    await page.getByTestId('profile-name').fill('Katherine Johnson');
    await page.getByTestId('profile-submit').click();

    // The confirm step is a proper alertdialog exposing both actions (a11y guard).
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('profile-confirm-save')).toBeVisible();
    await expect(page.getByTestId('profile-confirm-cancel')).toBeVisible();

    // Escape dismisses the confirmation without committing the edit.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('the notification center closes on Escape', async ({ page }) => {
    await openNotificationCenter(page);

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('notification-popover')).not.toBeVisible();
  });
});

/**
 * QA-9: the settings search filters the rail but does not navigate, so the pane
 * keeps showing whatever was open. When the filter dropped that section, the
 * modal contradicted itself — the open panel had no entry in the rail beside it.
 */
test.describe('Account settings — search', () => {
  test('the open section stays in the rail while an unrelated search runs', async ({
    page,
  }) => {
    test.skip(
      !(await verifyDatabaseConnection()),
      'DATABASE_URL must reach clinozy-be Postgres (mail_outbox)',
    );
    await registerNewUserAndGoToToday(page);
    await openSettingsHash(page, 'account', 'profile');
    await expect(page.getByTestId('settings-section-profile')).toBeVisible({
      timeout: 15000,
    });

    await page.getByTestId('settings-search').fill('passkey');

    // Security matched the query; Profile did not — and is still listed,
    // because it is the section filling the pane.
    await expect(page.getByTestId('settings-nav-account-security')).toBeVisible();
    await expect(page.getByTestId('settings-nav-account-sessions')).toBeHidden();
    const profile = page.getByTestId('settings-nav-account-profile');
    await expect(profile).toBeVisible();
    await expect(profile).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('settings-section-profile')).toBeVisible();
  });
});

/**
 * QA-6 reported the Profile Email field as "disabled but empty". It is not: the
 * address is there, it survives a reload, and — unlike the fields beside it —
 * it is readable from the DOM `value` ATTRIBUTE as well as the property.
 *
 * That distinction is the whole point of the second half of this test. The
 * editable fields are `register()`-ed, so React never writes their attribute
 * and `getAttribute('value')` is `null` for text a user can plainly see; the
 * Email field is controlled, so its attribute is written. An inspector that
 * reads attributes therefore reports the editable fields as empty and the Email
 * field as filled — the exact opposite of the report, and the same measurement
 * trap that produced QA-1.
 */
test.describe('Account settings — profile identity', () => {
  test('the Profile Email shows the signed-in address, before and after a reload', async ({
    page,
  }) => {
    test.skip(
      !(await verifyDatabaseConnection()),
      'DATABASE_URL must reach clinozy-be Postgres (mail_outbox)',
    );
    const { email } = await authenticateViaEmailCodeAndLand(page);

    await openSettingsHash(page, 'account', 'profile');
    await expect(page.getByTestId('profile-email')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('profile-email')).toHaveValue(email);
    await expect(page.getByTestId('profile-email')).toBeDisabled();

    // A cold boot rebuilds the session from the refresh cookie, which is the
    // path that has to re-supply the address rather than carrying it over.
    await page.reload();
    await expect(page.getByTestId('profile-email')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('profile-email')).toHaveValue(email);

    const readings = await page.evaluate(() => {
      const field = (id: string) =>
        document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`);
      return {
        emailAttribute: field('profile-email')?.getAttribute('value') ?? null,
        nameAttribute: field('profile-name')?.getAttribute('value') ?? null,
        nameProperty: field('profile-name')?.value ?? null,
      };
    });
    expect(readings.emailAttribute).toBe(email);
    // The trap, pinned: the Name field carries text with no `value` attribute.
    expect(readings.nameAttribute).toBeNull();
    expect(readings.nameProperty).not.toBe('');
  });
});
