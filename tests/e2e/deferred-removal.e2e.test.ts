import {
  type APIRequestContext,
  expect,
  type Page,
  type Request,
  test,
} from '@playwright/test';

import { organizationClaimOf } from '@/shared/auth/token.ts';
import {
  expectRoomReady,
  openNewClinic,
  openRoomFromShell,
} from '@/tests/utils/e2e-app.ts';
import {
  createTeamOrgAndOpenToday,
  navigateInApp,
  selectOrganizationInSwitcher,
} from '@/tests/utils/e2e-auth.ts';
import {
  clickTestId,
  expectAppHeaderReady,
  expectLoginFormReady,
} from '@/tests/utils/e2e-hybrid.ts';
import {
  createSessionViaEmailCode,
  pollInvitationTokenFromMailOutbox,
  uniqueE2eEmail,
  verifyDatabaseConnection,
} from '@/tests/utils/e2e-session.ts';
import { bearerHeaders, grantInvitableSeats } from '@/tests/utils/e2e-tenancy.ts';
import { echoedInvitationToken } from '@/tests/utils/e2e-verification-code.ts';

/*
 * A confirmed removal is sent, whatever happens to the page
 * (iterations/fix-removals-plan-changes-and-roles-2026-12-29-sbdp, bug 31).
 *
 * "Delete this user?" keeps its Undo in the page for ten seconds. Each test confirms one, does
 * something to the page inside the ten seconds, and asks clinozy-be — over a session of its own —
 * whether the person is still in the clinic.
 *
 * Local only: it needs clinozy-be on :3000 with team organizations on, and DATABASE_URL.
 */

const API = '/api/v1';
const MEMBERSHIPS = `${API}/tenancy/organization/memberships`;

/** The Undo window, and a second for the request behind it. */
const UNDO_WINDOW_MS = 10_000;

/** A clinic with one joined person besides its owner. */
interface Clinic {
  slug: string;
  organizationId: string;
  person: { email: string; membershipId: string };
  /** Whether clinozy-be has the person in the clinic: it answers an ended membership too. */
  isPersonIn: () => Promise<boolean>;
  /** Invites the same person again; clinozy-be gives them their old membership back. */
  inviteAgain: () => Promise<string>;
}

/** Opens the owner's new clinic in `page` and has one invited person join it. */
async function openClinicWithPerson(page: Page, api: APIRequestContext): Promise<Clinic> {
  const { slug, email: ownerEmail } = await openNewClinic(page);
  await grantInvitableSeats(slug);
  // A session of the owner's own, beside the page's: neither retires the other's token.
  const owner = await createSessionViaEmailCode(api, ownerEmail);
  const organizations = await api.get(`${API}/users/me/organizations`, {
    headers: bearerHeaders(owner.accessToken),
  });
  const { data: mine } = (await organizations.json()) as {
    data: { id: string; slug: string }[];
  };
  const organizationId = mine.find((each) => each.slug === slug)?.id ?? '';
  const switched = await api.post(`${API}/auth/switch-to-organization`, {
    headers: bearerHeaders(owner.accessToken),
    data: { organization_id: organizationId },
  });
  const token = ((await switched.json()) as { data: { access_token: string } }).data
    .access_token;

  const roles = await api.get(`${API}/tenancy/organization/roles`, {
    headers: bearerHeaders(token),
  });
  const role = (
    (await roles.json()) as { data: { id: string; name: string }[] }
  ).data.find(({ name }) => name === 'Front desk');
  const email = uniqueE2eEmail('removed');
  const invite = () =>
    api.post(MEMBERSHIPS, {
      headers: bearerHeaders(token, true),
      data: { email, role_ids: [role?.id] },
    });
  const invited = await invite();
  expect(invited.status(), await invited.text()).toBe(200);
  const { data: membership } = (await invited.json()) as {
    data: { id: string; invitation: { id: string } };
  };
  const joining = await createSessionViaEmailCode(api, email);
  const accepted = await api.post(
    `${API}/tenancy/membership-invitations/${membership.invitation.id}/accept`,
    {
      headers: bearerHeaders(joining.accessToken, true),
      data: {
        token:
          (await echoedInvitationToken(invited)) ??
          (await pollInvitationTokenFromMailOutbox(email)),
      },
    },
  );
  expect(accepted.status(), await accepted.text()).toBe(200);

  const isPersonIn = async () => {
    const response = await api.get(`${MEMBERSHIPS}/${membership.id}`, {
      headers: bearerHeaders(token),
    });
    expect(response.status()).toBe(200);
    const { data } = (await response.json()) as { data: { ended_at: string | null } };
    return data.ended_at === null;
  };
  expect(await isPersonIn()).toBe(true);
  return {
    slug,
    organizationId,
    person: { email, membershipId: membership.id },
    isPersonIn,
    inviteAgain: async () => {
      const again = await invite();
      expect(again.status(), await again.text()).toBe(200);
      return ((await again.json()) as { data: { id: string } }).data.id;
    },
  };
}

const personRow = (page: Page, clinic: Clinic) =>
  page.getByTestId('users-team-table-row').filter({ hasText: clinic.person.email });

/** Confirms "Delete this user?" for the clinic's person; the ten seconds run from here. */
async function confirmDelete(page: Page, clinic: Clinic): Promise<void> {
  await navigateInApp(page, `/organization/${clinic.slug}/users`);
  await expectRoomReady(page, 'users');
  const row = personRow(page, clinic);
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.hover();
  await row.getByRole('button', { name: 'Delete' }).click();
  await clickTestId(page, 'confirm-reason-not-needed');
  await clickTestId(page, 'confirm-accept');
  await expect(row).toHaveCount(0);
}

/** The removal requests `page` sends, from now on. */
function removalsSentBy(page: Page): Request[] {
  const sent: Request[] = [];
  page.context().on('request', (request) => {
    if (request.method() === 'DELETE' && request.url().includes(MEMBERSHIPS)) {
      sent.push(request);
    }
  });
  return sent;
}

/** The person is out of the clinic well before the ten seconds would have been over. */
async function expectEndedAtOnce(clinic: Clinic): Promise<void> {
  await expect.poll(clinic.isPersonIn, { timeout: 7_000 }).toBe(false);
}

test.describe('A confirmed removal is sent, whatever happens to the page', () => {
  let api: APIRequestContext;

  test.beforeEach(async ({ playwright }) => {
    test.setTimeout(120_000);
    test.skip(
      !(await verifyDatabaseConnection()),
      'DATABASE_URL must reach clinozy-be Postgres (auth.mail_outbox)',
    );
    api = await playwright.request.newContext({ baseURL: 'http://localhost:3000' });
  });

  test.afterEach(async () => {
    await api?.dispose();
  });

  test('closing the tab sends it', async ({ page, context }) => {
    const clinic = await openClinicWithPerson(page, api);
    // Closing the only tab would end the browser with it.
    await context.newPage();
    await confirmDelete(page, clinic);
    await page.close({ runBeforeUnload: true });
    await expectEndedAtOnce(clinic);
  });

  test('reloading sends it, and the list comes back without the person', async ({
    page,
  }) => {
    const clinic = await openClinicWithPerson(page, api);
    // With any `page.route` left, the test tool holds a cross-origin request and drops it when its
    // page goes; the browser alone finishes it.
    await page.unrouteAll();
    await confirmDelete(page, clinic);
    await page.reload();
    await expectEndedAtOnce(clinic);
    await expectRoomReady(page, 'users');
    // It went out as the page went: the next start had nothing left to finish.
    await expect(page.getByText('went through')).toHaveCount(0);
    await expect(personRow(page, clinic)).toHaveCount(0);
  });

  test('another tab of the room, or another room, sends it — once', async ({ page }) => {
    const clinic = await openClinicWithPerson(page, api);
    const sent = removalsSentBy(page);
    await confirmDelete(page, clinic);
    // Until clinozy-be has answered, nothing says that the person is gone.
    await expect(
      page.getByText(`Removing ${clinic.person.email}…`).first(),
    ).toBeVisible();
    await expect(page.getByText(`${clinic.person.email} removed`)).toHaveCount(0);
    await navigateInApp(page, `/organization/${clinic.slug}/users/roles`);
    await expectEndedAtOnce(clinic);
    await expect(page.getByText(`${clinic.person.email} removed`).first()).toBeVisible();
    await expect(page.getByText('Action cancelled')).toHaveCount(0);

    await openRoomFromShell(page, 'leads', 'desktop');
    await page.waitForTimeout(UNDO_WINDOW_MS);
    expect(sent).toHaveLength(1);
  });

  test('switching clinic sends it in the clinic it was started in', async ({ page }) => {
    const clinic = await openClinicWithPerson(page, api);
    const other = await createTeamOrgAndOpenToday(page);
    await navigateInApp(page, `/organization/${clinic.slug}`);
    await expectRoomReady(page, 'today');
    const sent = removalsSentBy(page);
    await confirmDelete(page, clinic);
    await selectOrganizationInSwitcher(page, other.slug);
    await expect(page).toHaveURL(
      (url) => url.pathname.startsWith(`/organization/${other.slug}/`),
      {
        timeout: 15_000,
      },
    );
    await expectEndedAtOnce(clinic);
    await page.waitForTimeout(UNDO_WINDOW_MS);
    const claims = sent.map((request) =>
      organizationClaimOf((request.headers().authorization ?? '').replace('Bearer ', '')),
    );
    expect(claims).toEqual([clinic.organizationId]);
  });

  test('signing out sends it before the session ends', async ({ page }) => {
    const clinic = await openClinicWithPerson(page, api);
    await confirmDelete(page, clinic);
    await expectAppHeaderReady(page);
    await clickTestId(page, 'user-menu-trigger');
    await clickTestId(page, 'logout-button');
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
    await expectLoginFormReady(page);
    await expectEndedAtOnce(clinic);
  });

  test('Undo brings the person back, and nothing is sent', async ({ page }) => {
    const clinic = await openClinicWithPerson(page, api);
    const sent = removalsSentBy(page);
    await confirmDelete(page, clinic);
    await page.getByTestId('toast-action').first().click();
    await expect(personRow(page, clinic)).toBeVisible();
    await page.waitForTimeout(UNDO_WINDOW_MS + 1_000);
    await page.reload();
    await expectRoomReady(page, 'users');
    await expect(personRow(page, clinic)).toBeVisible({ timeout: 15_000 });
    expect(sent).toHaveLength(0);
    expect(await clinic.isPersonIn()).toBe(true);
  });

  test('someone removed as the tab closed and invited again is not removed a second time', async ({
    page,
  }) => {
    const clinic = await openClinicWithPerson(page, api);
    const sent = removalsSentBy(page);
    await confirmDelete(page, clinic);
    await page.goto('about:blank');
    await expectEndedAtOnce(clinic);
    // Same person, same membership id: only its times tell the two apart.
    expect(await clinic.inviteAgain()).toBe(clinic.person.membershipId);
    const sentBefore = sent.length;
    const lookedUp = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        response.url().endsWith(`${MEMBERSHIPS}/${clinic.person.membershipId}`),
      { timeout: 20_000 },
    );
    await page.goto(`/organization/${clinic.slug}/users`);
    await lookedUp;
    await expect(personRow(page, clinic)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1_000);
    expect(sent).toHaveLength(sentBefore);
    expect(await clinic.isPersonIn()).toBe(true);
    await expect(page.getByText('did not go through')).toHaveCount(0);
  });

  test('a removal that never reached clinozy-be is finished at the next start', async ({
    page,
  }) => {
    const clinic = await openClinicWithPerson(page, api);
    // The browser dies: this page gets no removal out, not even as it goes. Its own `fetch`, not
    // `page.route`: the browser finishes a `keepalive` request outside the page, past any route.
    await page.evaluate(() => {
      const send = window.fetch.bind(window);
      window.fetch = (input, init) =>
        init?.method === 'DELETE'
          ? Promise.reject(new TypeError('Failed to fetch'))
          : send(input, init);
    });
    await confirmDelete(page, clinic);
    await page.goto('about:blank');
    await page.waitForTimeout(1_000);
    expect(await clinic.isPersonIn()).toBe(true);
    await page.goto(`/organization/${clinic.slug}/users`);
    await expect(page.getByText('went through').first()).toBeVisible({ timeout: 20_000 });
    await expectEndedAtOnce(clinic);
    await expect(personRow(page, clinic)).toHaveCount(0);
  });
});
