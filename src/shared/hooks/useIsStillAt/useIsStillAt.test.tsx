import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { runForForm } from './form-left.ts';
import { useIsStillAt } from './useIsStillAt.ts';
import { useIsUncovered } from './useIsUncovered.ts';

const ASHA = '/patients/pat_asha';

/** The question as each render asked it, on a router that renders one page for every path. */
async function questions(within?: string, ask = useIsStillAt) {
  const asked: (() => boolean)[] = [];
  function Probe() {
    asked.push(ask(within));
    return null;
  }
  const router = createRouter({
    routeTree: createRootRoute({ component: Probe, notFoundComponent: () => null }),
    history: createMemoryHistory({ initialEntries: [`${ASHA}/edit`] }),
  });
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(asked.length).toBeGreaterThan(0));
  const go = (href: string) => act(() => router.navigate({ href }));
  return { asked, go };
}

describe('useIsStillAt (bug 62)', () => {
  it('holds on the page it was asked on — its search may change — and no longer after it', async () => {
    const { asked, go } = await questions();
    const [first] = asked;
    expect(first?.()).toBe(true);
    await go(`${ASHA}/edit?step=clinic`);
    expect(first?.()).toBe(true);
    await go('/patients/pat_bharat/edit');
    expect(first?.()).toBe(false);
    // The page's own render asks about itself, though the component never unmounted.
    expect(asked.at(-1)?.()).toBe(true);
  });

  it('is over for a save whose form has gone, though the address is the same again', async () => {
    const { asked, go } = await questions();
    const [first] = asked;
    await go('/patients');
    await go(`${ASHA}/edit?step=clinic#settings`);
    const told: (boolean | undefined)[] = [];
    runForForm(false, () => told.push(first?.()));
    runForForm(true, () => told.push(first?.()));
    expect(told).toEqual([false, true]);
    expect(first?.()).toBe(true);
  });

  it('holds everywhere under a given path, and not beside it', async () => {
    const { asked, go } = await questions(ASHA);
    const [first] = asked;
    await go(`${ASHA}/notes`);
    expect(first?.()).toBe(true);
    await go('/patients/pat_ashabhai/notes');
    expect(first?.()).toBe(false);
  });
});

describe('useIsUncovered (bug 62)', () => {
  it.each(['?dialog=invoices%2Fcreate', '#settings'])(
    'is over once %s opened over the page, and holds under what was there already',
    async (over) => {
      const { asked, go } = await questions(undefined, useIsUncovered);
      const [first] = asked;
      expect(first?.()).toBe(true);
      await go(`${ASHA}/edit?step=clinic`);
      expect(first?.()).toBe(true);
      await go(`${ASHA}/edit${over}`);
      expect(first?.()).toBe(false);
      expect(asked.at(-1)?.()).toBe(true);
    },
  );
});
