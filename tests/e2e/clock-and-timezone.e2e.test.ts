import { readFile } from 'node:fs/promises';

import { expect, type Page, test } from '@playwright/test';

import {
  APP_VIEWPORTS,
  expectDrawer,
  openNewClinic,
  openRoomFromShell,
} from '@/tests/utils/e2e-app.ts';
import { byTestId, openAppearanceDrawer } from '@/tests/utils/e2e-hybrid.ts';
import { verifyDatabaseConnection } from '@/tests/utils/e2e-session.ts';

/**
 * Times follow the picked clock and the clinic's timezone
 * (iterations/fix-unsaved-forms-print-clock-2026-12-29-eija): the browser is in New York, the
 * clinic in India.
 */
test.use({ viewport: APP_VIEWPORTS.desktop, timezoneId: 'America/New_York' });

test.beforeEach(async () => {
  test.skip(
    !(await verifyDatabaseConnection()),
    'DATABASE_URL must reach clinozy-be Postgres (auth.mail_outbox)',
  );
});

/** Appearance › Clock format › 24-hour, then the drawer closed. */
async function pickTheDayClock(page: Page): Promise<void> {
  await openAppearanceDrawer(page);
  await byTestId(page, 'hour-cycle-h23').click();
  await page.keyboard.press('Escape');
  await expect(byTestId(page, 'hour-cycle-h23')).toBeHidden();
}

test('the calendar’s hours follow the picked 24-hour clock', async ({ page }) => {
  await openNewClinic(page, { seed: true });
  await pickTheDayClock(page);
  await openRoomFromShell(page, 'appointments', 'desktop');
  const room = byTestId(page, 'appointments-page');
  await expect(room.getByText(/^\d{2}:\d{2}$/).first()).toBeVisible({ timeout: 15_000 });
  await expect(room.getByText(/\d\s?[AP]M\b/i)).toHaveCount(0);

  const slug = new URL(page.url()).pathname.split('/')[2] ?? '';
  await page.goto(`/organization/${slug}/appointments?view=day`);
  await expect(room.getByText('09:00', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(room.getByText('13:00', { exact: true })).toBeVisible();
});

test('an exported payment carries the time the page shows', async ({ page }) => {
  const { seed } = await openNewClinic(page, { seed: true });
  await pickTheDayClock(page);
  await openRoomFromShell(page, 'payments', 'desktop');
  await byTestId(page, 'payments-receive').click();
  await expectDrawer(page, 'receive-drawer');
  await byTestId(page, 'receive-drawer-patient').click();
  await byTestId(page, 'receive-drawer-patient-search').fill('Asha');
  await byTestId(page, `receive-drawer-patient-option-${seed?.patientId ?? ''}`).click();
  const amount = byTestId(page, 'receive-drawer-splits-amount');
  await amount.fill('');
  await amount.fill('500');
  await byTestId(page, 'receive-drawer-save').click();
  await expect(byTestId(page, 'payment-received')).toBeVisible({ timeout: 15_000 });
  await byTestId(page, 'receive-drawer-done').click();
  await expect(byTestId(page, 'receive-drawer')).toHaveCount(0, { timeout: 15_000 });

  const row = page.getByRole('row').filter({ hasText: 'PAY-1' }).first();
  await expect(page.getByText('PAY-1', { exact: true })).toBeVisible({ timeout: 15_000 });
  const shown = /\b\d{2}:\d{2}\b/.exec((await row.textContent()) ?? '')?.[0];
  expect(shown, 'the When cell shows a 24-hour time').toBeTruthy();

  await row.getByRole('checkbox').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    byTestId(page, 'payments-table-bulk-export').click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain(` ${shown},`);
});
