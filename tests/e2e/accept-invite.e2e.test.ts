import { expect, test } from '@playwright/test';

import { navigateInApp, registerNewUserAndGoToToday } from '@/tests/utils/e2e-auth.ts';
import { expectLoginFormReady, gotoApp } from '@/tests/utils/e2e-hybrid.ts';
import { verifyDatabaseConnection } from '@/tests/utils/e2e-session.ts';

test.describe('Accept invite', () => {
  test('a signed-out visitor is sent to sign-in with the invite preserved', async ({
    page,
  }) => {
    // `/accept-invite/$invitationId` is auth-required (INV-4, `requireAuth` in the
    // route's `beforeLoad`): the recipient of an invite email is usually NOT signed
    // in, and that is the common path — so a guest goes to sign-in FIRST, with the
    // invite page carried as the post-login redirect. The single-use token never
    // rides in that URL: it waits in the tab's sessionStorage (E-5). The page's
    // error card is for a signed-in user; a guest never sees it.
    await gotoApp(page, '/accept-invite/inv_expired?token=tok_e2e_guest');

    await expect(page).toHaveURL(/\/login\?redirect=/, { timeout: 10000 });
    const redirect = new URL(page.url()).searchParams.get('redirect') ?? '';
    expect(redirect).toContain('/accept-invite/inv_expired');
    expect(page.url()).not.toContain('tok_e2e_guest');
    expect(
      await page.evaluate(() => sessionStorage.getItem('clinozy:accept-invite-token')),
    ).toContain('tok_e2e_guest');
    await expectLoginFormReady(page);
  });

  test('malformed invitation id in URL shows 404', async ({ page }) => {
    await gotoApp(page, '/accept-invite/not-a-valid-invitation-id');
    await expect(page.getByTestId('not-found-page')).toBeVisible({ timeout: 10000 });
  });

  test('accept-invite without an invitation id falls through to 404', async ({
    page,
  }) => {
    // The route is /accept-invite/$invitationId — a bare /accept-invite has no
    // match and lands on the splat 404.
    await gotoApp(page, '/accept-invite');
    await expect(page.getByTestId('not-found-page')).toBeVisible({ timeout: 10000 });
  });

  test('a signed-in user with an unusable invite gets the error card and a way back', async ({
    page,
  }) => {
    test.skip(
      !(await verifyDatabaseConnection()),
      'DATABASE_URL must reach clinozy-be Postgres (mail_outbox)',
    );
    await registerNewUserAndGoToToday(page);

    // No `?token` — the page tries the in-app accept (D84), and clinozy-be refuses an
    // invitation it does not know.
    await navigateInApp(page, '/accept-invite/inv_expired');
    await expect(page.getByTestId('accept-invite-page')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('accept-invite-error')).toBeVisible({ timeout: 10000 });

    // An invitation that can never work offers no Try again; signed in, the way on is a real
    // anchor to the person's clinics.
    await expect(page.getByTestId('accept-invite-retry')).toHaveCount(0);
    await expect(page.getByTestId('accept-invite-way-on')).toHaveAttribute(
      'href',
      /\/organization$/,
    );
  });
});
