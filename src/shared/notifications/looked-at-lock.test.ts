import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { claimNotice, holdWhileLookedAt, isClinicLookedAt } from './looked-at-lock.ts';

const looking = { value: true };
vi.mock('./desktop.ts', () => ({ isTabLookedAt: () => looking.value }));

/** A stand-in for the browser's lock manager, shared by every "tab" of a test. */
function lockManager() {
  const held: { name: string }[] = [];
  return {
    held,
    request: vi.fn(
      async (
        name: string,
        options: { ifAvailable?: boolean },
        run: (lock: { name: string } | null) => Promise<void> | undefined,
      ) => {
        if (options.ifAvailable && held.some((lock) => lock.name === name)) {
          await run(null);
          return;
        }
        const lock = { name };
        held.push(lock);
        await run(lock);
        held.splice(held.indexOf(lock), 1);
      },
    ),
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

  it('of another tab is told apart by clinic', async () => {
    const stop = holdWhileLookedAt('org_a');
    const theirs = { name: locks?.held[0]?.name ?? '' };
    await look(false);
    // This tab is in the background; another one of the clinic is looked at.
    locks?.held.push(theirs);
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

  // Focus inside a frame (a payment form) keeps `hasFocus()` true and says nothing to this window
  // when the person then goes to another app.
  it('is not taken for looking once the person left from inside a frame', async () => {
    const stop = holdWhileLookedAt('org_a');
    window.dispatchEvent(new Event('blur')); // into the frame: still looked at
    expect(locks?.held).toHaveLength(1);
    looking.value = false; // to another app: no event here
    await expect(isClinicLookedAt('org_a')).resolves.toBe(false);
    expect(locks?.held).toHaveLength(0);
    stop();
  });

  it('is let go of by itself within seconds, for the other tabs that ask', async () => {
    vi.useFakeTimers();
    try {
      const stop = holdWhileLookedAt('org_a');
      looking.value = false;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(locks?.held).toHaveLength(0);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('claimNotice', () => {
  it('gives a notice to one tab only, for as long as that tab lives', async () => {
    await expect(claimNotice('ntf_a')).resolves.toBe(true);
    await expect(claimNotice('ntf_a')).resolves.toBe(false);
    await expect(claimNotice('ntf_b')).resolves.toBe(true);
  });

  it('gives it where tabs cannot ask each other, or the browser fails to answer', async () => {
    locks?.request.mockRejectedValue(new Error('refused'));
    await expect(claimNotice('ntf_a')).resolves.toBe(true);
    locks = undefined;
    await expect(claimNotice('ntf_a')).resolves.toBe(true);
  });
});
