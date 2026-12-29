import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { holdWhileLookedAt, isClinicLookedAt } from './looked-at-lock.ts';

const looking = { value: true };
vi.mock('./desktop.ts', () => ({ isTabLookedAt: () => looking.value }));

/** A stand-in for the browser's lock manager, shared by every "tab" of a test. */
function lockManager() {
  const held: { name: string }[] = [];
  return {
    held,
    request: vi.fn(async (name: string, _options: unknown, run: () => Promise<void>) => {
      const lock = { name };
      held.push(lock);
      await run();
      held.splice(held.indexOf(lock), 1);
    }),
    query: vi.fn(async () => ({ held })),
  };
}

let locks: ReturnType<typeof lockManager> | undefined;

/** The person looks here, or somewhere else. */
async function look(here: boolean) {
  looking.value = here;
  window.dispatchEvent(new Event(here ? 'focus' : 'blur'));
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  looking.value = true;
  locks = lockManager();
  Object.defineProperty(navigator, 'locks', { get: () => locks, configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
});

describe('the lock of a clinic that is looked at', () => {
  it('is held only while this tab is looked at', async () => {
    const stop = holdWhileLookedAt('org_a');
    expect(locks?.held).toHaveLength(1);
    // Looking on does not pile locks up.
    await look(true);
    expect(locks?.held).toHaveLength(1);
    await look(false);
    expect(locks?.held).toHaveLength(0);
    await look(true);
    expect(locks?.held).toHaveLength(1);
    stop();
    await vi.waitFor(() => expect(locks?.held).toHaveLength(0));
    await look(false);
    await look(true);
    expect(locks?.held).toHaveLength(0);
  });

  it('tells another tab of the same clinic, and not one of another clinic', async () => {
    const stop = holdWhileLookedAt('org_a');
    looking.value = false; // this test now speaks for the tab in the background
    await expect(isClinicLookedAt('org_a')).resolves.toBe(true);
    await expect(isClinicLookedAt('org_b')).resolves.toBe(false);
    stop();
  });

  it('knows about its own tab alone in a browser without Web Locks', async () => {
    locks = undefined;
    holdWhileLookedAt('org_a')();
    await expect(isClinicLookedAt('org_a')).resolves.toBe(true);
    looking.value = false;
    await expect(isClinicLookedAt('org_a')).resolves.toBe(false);
  });

  it('takes a lock manager that fails for nobody looking', async () => {
    looking.value = false;
    locks?.query.mockRejectedValue(new Error('refused'));
    await expect(isClinicLookedAt('org_a')).resolves.toBe(false);
  });
});
