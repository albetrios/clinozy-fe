import {
  type APIRequestContext,
  expect,
  type Page,
  type Route,
  test,
} from '@playwright/test';

import {
  APP_VIEWPORTS,
  expectRoomReady,
  hideDevtools,
  openNewClinic,
} from '@/tests/utils/e2e-app.ts';
import { establishSessionInPage, navigateInApp } from '@/tests/utils/e2e-auth.ts';
import {
  clickTestId,
  expectLoginFormReady,
  gotoApp,
  openAccountMenu,
} from '@/tests/utils/e2e-hybrid.ts';
import {
  createSessionViaEmailCode,
  pollInvitationTokenFromMailOutbox,
  uniqueE2eEmail,
  verifyDatabaseConnection,
} from '@/tests/utils/e2e-session.ts';
import { bearerHeaders, createTeamInvitation } from '@/tests/utils/e2e-tenancy.ts';

/*
 * The person's photo, Settings over the page as it is, and "Go home" from a lost clinic
 * (iterations/fix-removals-plan-changes-and-roles-2026-12-29-sbdp, bugs 32, 36 and 33).
 *
 * Local only: it needs clinozy-be on :3000 with team organizations on, and DATABASE_URL.
 */

const API = '/api/v1';
const MEMBERSHIPS = `${API}/tenancy/organization/memberships`;

test.beforeEach(async () => {
  test.setTimeout(120_000);
  test.skip(
    !(await verifyDatabaseConnection()),
    'DATABASE_URL must reach clinozy-be Postgres (auth.mail_outbox)',
  );
});

/** Every way into Settings a member has from the menu, and the panel each opens. */
const MENU_ROWS = [
  ['account-menu-identity', 'account/profile'],
  ['user-menu-settings', 'account/profile'],
  ['account-menu-security', 'account/security'],
  ['account-menu-billing', 'account/billing'],
  ['account-menu-devices', 'account/sessions'],
] as const;

test.describe('Settings opens over the page as it is (bug 36)', () => {
  for (const [tier, viewport] of Object.entries(APP_VIEWPORTS)) {
    test(`the filter stays, from each menu row and Ctrl+K, at ${viewport.width}px (${tier})`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const { slug } = await openNewClinic(page);
      const leads = `/organization/${slug}/leads`;
      await navigateInApp(page, `${leads}?q=asha`);
      await expectRoomReady(page, 'leads');

      /** Settings is up on `panel` with the filter in the address; Escape leaves the page as it was. */
      const expectOverThePage = async (panel: string) => {
        await expect(page.getByTestId('settings-modal')).toBeVisible({ timeout: 15_000 });
        await expect(page).toHaveURL((url) =>
          url.href.endsWith(`${leads}?q=asha#settings/${panel}`),
        );
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('settings-modal')).toHaveCount(0);
        await expect(page).toHaveURL((url) => url.href.endsWith(`${leads}?q=asha`));
      };

      for (const [row, panel] of MENU_ROWS) {
        // Settings is still sliding out: a press on the avatar can land on its overlay.
        await expect(() => openAccountMenu(page)).toPass({ timeout: 20_000 });
        await clickTestId(page, row);
        await expectOverThePage(panel);
      }

      await page.keyboard.press('ControlOrMeta+k');
      await expect(page.getByTestId('command-palette')).toBeVisible();
      await page.getByTestId('command-palette-search').fill('user settings');
      await page.getByRole('option', { name: /User settings/ }).click();
      await expectOverThePage('account/profile');
    });
  }
});

test.describe('The photo shows wherever the team is drawn (bug 32)', () => {
  const PHOTO = '/e2e-photo.png';
  /** One green pixel. */
  const PIXEL = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );

  /** clinozy-be's own answer, with the owner's photo on it (no object storage runs locally). */
  const withPhoto = async (route: Route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const body = (await response.json()) as {
      data: { user?: { avatar_url: string } } | { user?: { avatar_url: string } }[];
    };
    for (const row of [body.data].flat()) if (row.user) row.user.avatar_url = PHOTO;
    return route.fulfill({ response, json: body });
  };

  test('header, account menu and Users — and the letters when it fails', async ({
    page,
  }) => {
    let photoWorks = true;
    await page.route(`**${PHOTO}`, (route) =>
      photoWorks
        ? route.fulfill({ contentType: 'image/png', body: PIXEL })
        : route.fulfill({ status: 403, body: '' }),
    );
    await page.route(`**${API}/auth/me/context`, withPhoto);
    await page.route(
      (url) => url.pathname === MEMBERSHIPS,
      (route) =>
        route.request().method() === 'GET' ? withPhoto(route) : route.fallback(),
    );
    const { slug } = await openNewClinic(page);
    const photoIn = (testId: string) =>
      page.getByTestId(testId).getByTestId('person-avatar-photo').first();

    await expect(photoIn('user-menu-trigger')).toBeVisible();
    await openAccountMenu(page);
    await expect(photoIn('account-menu-identity')).toBeVisible();
    await page.keyboard.press('Escape');
    await navigateInApp(page, `/organization/${slug}/users`);
    await expect(photoIn('users-team-table-row')).toBeVisible({ timeout: 15_000 });

    photoWorks = false;
    await page.goto(`/organization/${slug}/users`);
    await expect(page.getByTestId('users-team-table-row').first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId('person-avatar-photo')).toHaveCount(0);
    await expect(page.getByTestId('user-menu-trigger')).toContainText(/\p{L}/u);
  });
});

test.describe('"Go home" leaves a clinic that is lost (bug 33)', () => {
  let api: APIRequestContext;

  test.beforeEach(async ({ playwright }) => {
    api = await playwright.request.newContext({ baseURL: 'http://localhost:3000' });
  });
  test.afterEach(async () => {
    await api.dispose();
  });

  /** Someone else's clinic that `email` has joined, and the owner's way to remove them from it. */
  async function joinAnothersClinic(playwrightApi: APIRequestContext, email: string) {
    const owner = await createSessionViaEmailCode(playwrightApi, uniqueE2eEmail('owner'));
    const name = `Lost ${crypto.randomUUID().slice(0, 6)}`;
    const invitation = await createTeamInvitation(
      playwrightApi,
      owner.accessToken,
      email,
      { name },
    );
    const token =
      invitation.invitationToken ?? (await pollInvitationTokenFromMailOutbox(email));
    const invitee = await createSessionViaEmailCode(playwrightApi, email);
    const accepted = await playwrightApi.post(
      `${API}/tenancy/membership-invitations/${invitation.invitationId}/accept`,
      { headers: bearerHeaders(invitee.accessToken, true), data: { token } },
    );
    expect(accepted.status(), await accepted.text()).toBe(200);

    const headers = bearerHeaders(invitation.teamToken);
    const removeThem = async () => {
      const team = await playwrightApi.get(MEMBERSHIPS, { headers });
      const { data } = (await team.json()) as {
        data: { id: string; user: { email: string } }[];
      };
      const membership = data.find((row) => row.user.email === email);
      const removed = await playwrightApi.delete(`${MEMBERSHIPS}/${membership?.id}`, {
        headers: bearerHeaders(invitation.teamToken, true),
        params: { reason: 'not_needed' },
      });
      expect(removed.status(), await removed.text()).toBe(204);
    };
    return { slug: invitation.orgSlug, name, removeThem };
  }

  const goHome = (page: Page) => page.getByRole('link', { name: 'Go home' });
  const lostToast = (page: Page, name: string) =>
    page.getByText(`You no longer have access to ${name}`);

  /** Stands in the clinic, is removed from it, and opens the next room: the 404. */
  async function loseClinic(
    page: Page,
    clinic: Awaited<ReturnType<typeof joinAnothersClinic>>,
  ) {
    await navigateInApp(page, `/organization/${clinic.slug}`);
    await expectRoomReady(page, 'today');
    await clinic.removeThem();
    await navigateInApp(page, `/organization/${clinic.slug}/users`);
    await expect(page.getByTestId('not-found-page')).toBeVisible({ timeout: 20_000 });
  }

  test('removed, with a clinic of their own: it opens, once, with a message — and Back finds no way in', async ({
    page,
  }) => {
    const own = await openNewClinic(page);
    const clinic = await joinAnothersClinic(api, own.email);
    await loseClinic(page, clinic);

    const refreshes: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/auth/refresh')) refreshes.push(request.url());
    });
    await goHome(page).dblclick();
    await expect(page).toHaveURL(
      (url) => url.pathname.startsWith(`/organization/${own.slug}/today`),
      {
        timeout: 15_000,
      },
    );
    await expectRoomReady(page, 'today');
    await expect(lostToast(page, clinic.name).first()).toBeVisible();
    expect(refreshes).toHaveLength(1);

    // Back to the dead address: a 404 whose "Go home" leads to the live clinic.
    await page.goBack();
    await expect(page).toHaveURL((url) =>
      url.pathname.startsWith(`/organization/${clinic.slug}/`),
    );
    await expect(page.getByTestId('not-found-page')).toBeVisible({ timeout: 15_000 });
    await goHome(page).click();
    await expect(page).toHaveURL(
      (url) => url.pathname.startsWith(`/organization/${own.slug}/today`),
      {
        timeout: 15_000,
      },
    );
  });

  test('removed from their only clinic: the list of clinics, with a message', async ({
    page,
  }) => {
    await hideDevtools(page);
    await gotoApp(page, '/login');
    await expectLoginFormReady(page);
    const { email } = await createSessionViaEmailCode(page.request);
    const clinic = await joinAnothersClinic(api, email);
    const { accessToken } = await createSessionViaEmailCode(page.request, email);
    await establishSessionInPage(page, accessToken);
    await loseClinic(page, clinic);

    await goHome(page).click();
    await expect(page).toHaveURL(/\/organization$/, { timeout: 15_000 });
    await expect(page.getByTestId('organization-page')).toBeVisible();
    await expect(lostToast(page, clinic.name).first()).toBeVisible();
    await expect(
      page.getByTestId(`organization-picker-option-${clinic.slug}`),
    ).toHaveCount(0);
  });

  test('no internet: it says so and stays, and Try again goes home', async ({
    page,
    context,
  }) => {
    const own = await openNewClinic(page);
    const clinic = await joinAnothersClinic(api, own.email);
    await loseClinic(page, clinic);

    await context.setOffline(true);
    await goHome(page).click();
    const retry = page.getByTestId('toast-action').first();
    await expect(retry).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('not-found-page')).toBeVisible();
    await context.setOffline(false);
    await retry.click();
    await expect(page).toHaveURL(
      (url) => url.pathname.startsWith(`/organization/${own.slug}/today`),
      {
        timeout: 15_000,
      },
    );
  });

  test('a wrong link in a live clinic: home to the same clinic, asking nothing more', async ({
    page,
  }) => {
    const { slug } = await openNewClinic(page);
    // An unknown path inside a clinic goes to its home by itself; another address is the 404.
    await navigateInApp(page, '/organization/no-such-clinic-anywhere/today');
    await expect(page.getByTestId('not-found-page')).toBeVisible({ timeout: 15_000 });
    const asked: string[] = [];
    page.on('request', (request) => {
      if (/\/(?:auth\/refresh|users\/me\/organizations)/.test(request.url())) {
        asked.push(request.url());
      }
    });
    await goHome(page).click();
    await expect(page).toHaveURL(
      (url) => url.pathname.startsWith(`/organization/${slug}/today`),
      {
        timeout: 15_000,
      },
    );
    await expectRoomReady(page, 'today');
    await expect(page.getByText(/You no longer have access/)).toHaveCount(0);
    expect(asked).toEqual([]);
  });
});
