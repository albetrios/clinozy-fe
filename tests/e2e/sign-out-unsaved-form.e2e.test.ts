import { type BrowserContext, expect, type Page, test } from '@playwright/test';

import { APP_SPLASH_SKIP } from '@/lib/app-splash.ts';
import { openNewClinic } from '@/tests/utils/e2e-app.ts';
import { byTestId, expectLoginFormReady } from '@/tests/utils/e2e-hybrid.ts';
import { verifyDatabaseConnection } from '@/tests/utils/e2e-session.ts';

/**
 * The session ends while a form holds typed text
 * (iterations/fix-unsaved-forms-print-clock-2026-12-29-eija, bug 26).
 *
 * The browser asks "Leave site?" only while this tab is signed in
 * (`useUnsavedChangesGuard`), and what the page shows is hidden until the login
 * screen is up (`leaveForLogin` in `shared/auth/service.ts`).
 */

/** The seeded clinic's patient (`seedClinic`), whose check-in is being written. */
const PATIENT = 'Asha';

const TYPED = 'Redness is less, sleeping well';

/** Open the patient's new check-in and type into it: the page has been touched, so it may ask. */
async function openHalfFilledCheckIn(page: Page, path: string): Promise<void> {
  await page.goto(path);
  const field = byTestId(page, 'check-in-drawer').locator('textarea').first();
  await field.click({ timeout: 30_000 });
  await field.pressSequentially(TYPED);
  await expect(field).toHaveValue(TYPED);
  await expect.poll(() => readableText(page)).toContain(PATIENT);
}

/**
 * What a person can read on the page. `innerText` leaves out what is hidden inside the element
 * it is asked of, never that element itself, so it is asked of `<html>`: a hidden `<body>` reads
 * as nothing.
 */
const READABLE_TEXT = 'document.documentElement.innerText';

function readableText(page: Page): Promise<string> {
  return page.evaluate<string>(READABLE_TEXT);
}

/** How long the login page is held: longer than the second a clicked sign-out keeps its screen. */
const HOLD_MS = 4_000;

/** sessionStorage key the page being left writes what it shows into. */
const LOOKS = 'e2e:looks';

interface Look {
  /** The tab is on its way to the login page: the key a sign-out leaves for that load is set. */
  isLoginAsked: boolean;
  /** The document is still the patient's. */
  isPatientPage: boolean;
  readable: string;
}

/**
 * Looks at the page ten times a second, from inside it: the browser answers no outside question
 * about a page whose next load is pending.
 */
const RECORD_LOOKS = `(() => {
  const looks = [];
  setInterval(() => {
    looks.push({
      isLoginAsked: sessionStorage.getItem('${APP_SPLASH_SKIP}') !== null,
      isPatientPage: document.body.textContent.includes('${PATIENT}'),
      readable: ${READABLE_TEXT},
    });
    sessionStorage.setItem('${LOOKS}', JSON.stringify(looks));
  }, 100);
})()`;

/** The browser's own questions this page raises, each answered "Stay". */
function recordQuestions(page: Page): string[] {
  const questions: string[] = [];
  page.on('dialog', (dialog) => {
    questions.push(dialog.type());
    void dialog.dismiss();
  });
  return questions;
}

/**
 * Sign out in a tab of its own. A new clinic's set-up drawer opens there by itself at any
 * moment, over the account menu too: it is closed, and the menu opened again.
 */
async function signOutInAnotherTab(context: BrowserContext, slug: string): Promise<void> {
  const page = await context.newPage();
  await page.addLocatorHandler(byTestId(page, 'setup-drawer'), () =>
    page.keyboard.press('Escape'),
  );
  await page.goto(`/organization/${slug}/appointments`);
  const logOut = byTestId(page, 'logout-button');
  await expect(async () => {
    if (!(await logOut.isVisible())) {
      await byTestId(page, 'user-menu-trigger').click({ timeout: 10_000 });
    }
    await logOut.click({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}

test.describe('The session ends with a half-filled form open', () => {
  let slug: string;
  let checkIn: string;

  test.beforeEach(async ({ page }) => {
    test.setTimeout(180_000);
    expect(
      await verifyDatabaseConnection(),
      'DATABASE_URL must reach clinozy-be Postgres (auth.mail_outbox)',
    ).toBe(true);
    const clinic = await openNewClinic(page, { seed: true });
    slug = clinic.slug;
    checkIn = `/organization/${slug}/patients/${clinic.seed?.patientId}/check-ins/create`;
  });

  test('signed out in another tab: the login screen shows, no question asked', async ({
    page,
    context,
  }) => {
    const questions = recordQuestions(page);
    await openHalfFilledCheckIn(page, checkIn);

    await signOutInAnotherTab(context, slug);

    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
    await expectLoginFormReady(page);
    expect(questions).toEqual([]);
    expect(await readableText(page)).not.toContain(PATIENT);
  });

  test('two tabs, each with a half-filled form: both leave without a question', async ({
    page,
    context,
  }) => {
    const other = await context.newPage();
    const questions = [recordQuestions(page), recordQuestions(other)];
    await openHalfFilledCheckIn(page, checkIn);
    await openHalfFilledCheckIn(other, checkIn);

    // The form covers the account menu in both, so a third tab signs out.
    await signOutInAnotherTab(context, slug);

    for (const tab of [other, page]) {
      await expect(tab).toHaveURL(/\/login/, { timeout: 15_000 });
      await expectLoginFormReady(tab);
      expect(await readableText(tab)).not.toContain(PATIENT);
    }
    expect(questions).toEqual([[], []]);
  });

  test('a slow login page: no patient name can be read while it is on its way', async ({
    page,
    context,
  }) => {
    const questions = recordQuestions(page);
    await openHalfFilledCheckIn(page, checkIn);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isAsked = false;
    await page.route(
      (url) => url.pathname === '/login',
      async (route) => {
        isAsked = true;
        await held;
        // A load the page asked for twice is only wanted once.
        await route.continue().catch(() => undefined);
      },
    );
    await page.evaluate(RECORD_LOOKS);

    await signOutInAnotherTab(context, slug);
    await expect.poll(() => isAsked, { timeout: 15_000 }).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    release();
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
    await expectLoginFormReady(page);

    const looks = await page.evaluate<Look[], string>(
      (key) => JSON.parse(sessionStorage.getItem(key) ?? '[]') as Look[],
      LOOKS,
    );
    const whileHeld = looks.filter((look) => look.isLoginAsked);
    // The patient's page was there the whole time, and nothing of it could be read.
    expect(looks.some((look) => look.readable.includes(PATIENT))).toBe(true);
    expect(whileHeld.length).toBeGreaterThan(10);
    expect(whileHeld.every((look) => look.isPatientPage)).toBe(true);
    expect(whileHeld.filter((look) => look.readable.includes(PATIENT))).toEqual([]);
    expect(questions).toEqual([]);
  });

  for (const [how, cancel] of [
    ['Back', 'history.back()'],
    ['Stop', 'window.stop()'],
  ] as const) {
    test(`${how} while the login page loads slowly: it still comes`, async ({
      page,
      context,
    }) => {
      await openHalfFilledCheckIn(page, checkIn);
      // A step inside the app, so Back stays on this document instead of leaving it.
      await page.evaluate("history.pushState(history.state, '', location.href)");
      let asked = 0;
      await page.route(
        (url) => url.pathname === '/login',
        async (route) => {
          asked += 1;
          // The first load never answers; the one asked for after it was cancelled does.
          if (asked > 1) await route.continue().catch(() => undefined);
        },
      );
      await page.evaluate(`setTimeout(() => {
        addEventListener('beforeunload', () => setTimeout(() => ${cancel}, 1500), { once: true });
      })`);
      await signOutInAnotherTab(context, slug);
      await expect(page).toHaveURL(/\/login/, { timeout: 40_000 });
      await expectLoginFormReady(page);
      expect(asked).toBeGreaterThan(1);
    });
  }

  test('signed in, a reload still asks, and staying keeps the text', async ({ page }) => {
    const questions = recordQuestions(page);
    await openHalfFilledCheckIn(page, checkIn);

    // Dismissed, the reload never happens: no load to wait for.
    void page.reload({ timeout: 5_000 }).catch(() => undefined);
    await expect.poll(() => questions).toEqual(['beforeunload']);

    await expect(
      byTestId(page, 'check-in-drawer').locator('textarea').first(),
    ).toHaveValue(TYPED);
    expect(await readableText(page)).toContain(PATIENT);
  });
});
