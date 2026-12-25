import { expect, type Page, type PlaywrightWorkerArgs, test } from '@playwright/test';

import { establishSessionInPage, navigateInApp } from '@/tests/utils/e2e-auth.ts';
import { uniqueE2eEmail } from '@/tests/utils/e2e-faker.ts';
import { byTestId, gotoApp, openSettingsHash } from '@/tests/utils/e2e-hybrid.ts';
import {
  createSessionViaEmailCode,
  pollVerificationCodeFromMailOutbox,
  verifyDatabaseConnection,
} from '@/tests/utils/e2e-session.ts';
import { createTeamOrganization } from '@/tests/utils/e2e-tenancy.ts';

/**
 * Organization settings UI — the team-org admin surfaces (general, members,
 * roles, integrations/webhooks+API keys). The HTTP contracts live in
 * `tenancy-api.e2e.test.ts`; this drives the panels a team owner actually sees.
 */

/**
 * Provision a team org via the API and hydrate the team-scoped browser session,
 * landing on its home — Today, its owner's role home. Returns `null` when the env
 * can't provision one.
 */
async function landInTeamClinic(
  page: Page,
  playwright: PlaywrightWorkerArgs['playwright'],
): Promise<{ slug: string; email: string; signInCode: string } | null> {
  const api = await playwright.request.newContext({ baseURL: 'http://localhost:3000' });
  try {
    const { accessToken, email, code } = await createSessionViaEmailCode(api);
    const { org, teamToken } = await createTeamOrganization(api, accessToken);
    if (!org) return null;

    await gotoApp(page, '/login');
    await establishSessionInPage(page, teamToken);

    if (!org.slug) throw new Error('team org slug missing');
    await navigateInApp(page, `/organization/${org.slug}`);
    await expect(page.getByTestId('today-page')).toBeVisible({ timeout: 15000 });
    return { slug: org.slug, email, signInCode: code };
  } finally {
    await api.dispose();
  }
}

test.describe('Organization settings', () => {
  test.beforeEach(async () => {
    test.skip(
      !(await verifyDatabaseConnection()),
      'DATABASE_URL must reach clinozy-be Postgres (mail_outbox)',
    );
  });

  test('general section renders the org profile panel', async ({ page, playwright }) => {
    const ctx = await landInTeamClinic(page, playwright);
    test.skip(ctx === null, 'team org could not be provisioned in this environment');

    await openSettingsHash(page, 'organization', 'general');
    await expect(page.getByTestId('settings-section-org-general')).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  });

  /**
   * The Users room is the members surface (D17): where it is open — the local
   * environment turns the clinic rooms on, and the owner holds every code —
   * Settings › Members is a link to the Team, which drops the hash.
   */
  test('members section links into the Users room, which lists the creating owner', async ({
    page,
    playwright,
  }) => {
    const ctx = await landInTeamClinic(page, playwright);
    test.skip(ctx === null, 'team org could not be provisioned in this environment');

    await openSettingsHash(page, 'organization', 'members');
    const section = page.getByTestId('settings-organization-members');
    await expect(section).toBeVisible({ timeout: 15000 });
    // a11y guard: the section heading is exposed.
    await expect(section.getByRole('heading', { name: 'Members' })).toBeVisible();

    await byTestId(page, 'settings-members-open-users').click();
    await expect(page).toHaveURL(new RegExp(`/organization/${ctx?.slug}/users$`), {
      timeout: 15000,
    });
    await expect(page.getByTestId('settings-modal')).toHaveCount(0);
    // The creating owner is the sole member row.
    await expect(page.getByTestId('users-team-table-row')).toHaveCount(1, {
      timeout: 15000,
    });
  });

  /**
   * A QA sweep reported the invite dialog's Email field as unusable: the
   * recipient "is not retained" and an invite "cannot be prepared reliably".
   * The field was sound — the report read the `value` ATTRIBUTE (and
   * `defaultValue`), which stay empty for text a user types, while the `value`
   * PROPERTY carried the address all along.
   *
   * So the guard is the round trip, driven the way a person drives it:
   * key-by-key typing (not `fill()`, which sets the property in one shot and
   * would hide a per-keystroke reset), the property read the report should have
   * taken, and then the request clinozy-be actually receives. Asserting on the
   * REQUEST rather than on the resulting roster keeps this about the field: a
   * fresh team org sits on a one-seat plan, so the invite itself is answered
   * 409 `seat_limit_reached` here — a plan verdict, not a lost recipient.
   */
  test('the New user drawer sends the recipient a user typed', async ({
    page,
    playwright,
  }) => {
    const ctx = await landInTeamClinic(page, playwright);
    test.skip(ctx === null, 'team org could not be provisioned in this environment');

    // Inviting moved from Settings to the Users room's "New user" (D17).
    await navigateInApp(page, `/organization/${ctx?.slug}/users/create`);
    await expect(page.getByTestId('user-drawer')).toBeVisible({ timeout: 15000 });

    const recipient = uniqueE2eEmail('invite-retained');
    const emailField = byTestId(page, 'user-drawer-email');
    await emailField.click();
    await page.keyboard.type(recipient, { delay: 20 });

    // The property — what the form submits, and what the report read past.
    await expect(emailField).toHaveValue(recipient);
    // a11y guard: a retained, valid address leaves the field un-flagged.
    await expect(emailField).not.toHaveAttribute('aria-invalid', 'true');

    const invite = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().includes('/tenancy/organization/memberships'),
      { timeout: 15000 },
    );
    await byTestId(page, 'user-drawer-save').click();
    expect((await invite).postDataJSON()).toMatchObject({ email: recipient });
  });

  /**
   * The integrations panel listed and revoked API keys but offered no way to
   * make one, so the section opened on an empty state with no next action.
   *
   * This drives the whole round trip because two wire mismatches sat behind
   * that missing button and neither was visible from an empty organization:
   * the create body omitted the REQUIRED `scopes` and sent `expires_in_days`
   * as a string (a 400 before it reached the handler), and the row schema
   * asked for `prefix` where clinozy-be sends `key_prefix` (a parse failure the
   * moment an organization owned its first key). The final assertion — the new
   * key rendered in the LIST — is what pins the second one.
   */
  test('an API key can be created, revealed once, and then listed', async ({
    page,
    playwright,
  }) => {
    const ctx = await landInTeamClinic(page, playwright);
    test.skip(ctx === null, 'team org could not be provisioned in this environment');

    await openSettingsHash(page, 'account', 'integrations');
    await expect(page.getByTestId('settings-organization-integrations')).toBeVisible({
      timeout: 15000,
    });

    await byTestId(page, 'apikey-create-open').click();
    await expect(page.getByTestId('apikey-create-dialog')).toBeVisible({
      timeout: 10000,
    });
    await byTestId(page, 'apikey-name').fill('Production server');
    await byTestId(page, 'apikey-scope-organization:read').click();
    await byTestId(page, 'apikey-create').click();

    // A key outlives the session, so clinozy-be asks who is there first: the drawer emails a code.
    await expect(page.getByTestId('step-up-sent-to')).toBeVisible({ timeout: 15000 });
    await expect
      .poll(() => pollVerificationCodeFromMailOutbox(ctx?.email ?? ''), {
        timeout: 20000,
      })
      .not.toBe(ctx?.signInCode);
    await page
      .getByTestId('step-up-code')
      .fill(await pollVerificationCodeFromMailOutbox(ctx?.email ?? ''));
    await page.getByTestId('step-up-submit').click();

    // The secret is shown exactly once, and Done is held until acknowledged —
    // clinozy-be stores only a hash, so a stray dismissal costs a rotation.
    const secret = page.getByTestId('apikey-secret');
    await expect(secret).toBeVisible({ timeout: 15000 });
    await expect(secret).toHaveText(/^ak_\w+/);
    await expect(page.getByTestId('apikey-secret-done')).toBeDisabled();

    await byTestId(page, 'apikey-secret-ack').click();
    await expect(page.getByTestId('apikey-secret-done')).toBeEnabled();
    await byTestId(page, 'apikey-secret-done').click();

    await expect(
      page.getByTestId('apikeys-list').getByText('Production server'),
    ).toBeVisible({ timeout: 15000 });
  });

  test('roles section links into Roles & access, which lists the organization roles', async ({
    page,
    playwright,
  }) => {
    const ctx = await landInTeamClinic(page, playwright);
    test.skip(ctx === null, 'team org could not be provisioned in this environment');

    await openSettingsHash(page, 'organization', 'roles');
    await expect(page.getByTestId('settings-organization-roles')).toBeVisible({
      timeout: 15000,
    });
    await byTestId(page, 'settings-roles-open-users').click();
    await expect(page).toHaveURL(new RegExp(`/organization/${ctx?.slug}/users/roles`), {
      timeout: 15000,
    });
    await expect(byTestId(page, 'users-roles-list')).toBeVisible({ timeout: 15000 });
  });
});
