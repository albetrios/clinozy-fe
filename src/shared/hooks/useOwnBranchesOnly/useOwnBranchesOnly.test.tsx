import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/core/http/api.ts';
import type { OwnBranchesList } from '@/shared/api/app/own-branches-api.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';

import { useOwnBranchesOnly } from './useOwnBranchesOnly.ts';

const get = vi.spyOn(api, 'get');

/** The list's answer: no rows, and the flag when the server has one. */
const answer = (covers?: boolean) =>
  ({
    data: [],
    meta: covers === undefined ? {} : { covers_every_branch: covers },
  }) as never;

function ask(asked: OwnBranchesList | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useOwnBranchesOnly(asked), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  }).result;
}

beforeEach(() => {
  get.mockReset();
  signInTestMember();
});
afterEach(() => useOrganizationStore.getState().clearOrganization());

describe('useOwnBranchesOnly (bug 72)', () => {
  it.each([
    [{ list: 'appointments', contactId: 'con_a' }, '/app/appointments', 'contact_id'],
    [{ list: 'payments', patientId: 'pat_a' }, '/app/payments', 'patient_id'],
    [{ list: 'invoices', patientId: 'pat_a' }, '/app/invoices', 'patient_id'],
  ] as const)('asks %j of its own list, one row', async (asked, path, filter) => {
    get.mockResolvedValue(answer(false));
    const result = ask(asked);
    expect(result.current).toEqual({ ownBranchesOnly: false, isPending: true });
    await waitFor(() =>
      expect(result.current).toEqual({ ownBranchesOnly: true, isPending: false }),
    );
    expect(get).toHaveBeenCalledExactlyOnceWith(path, {
      query: { [filter]: 'contactId' in asked ? 'con_a' : 'pat_a', limit: 1 },
    });
  });

  it.each([
    ['every branch', () => get.mockResolvedValue(answer(true))],
    ['a server without the field', () => get.mockResolvedValue(answer())],
    ['a failed read', () => get.mockRejectedValue(new TypeError('Failed to fetch'))],
  ])('keeps the words there were for %s', async (_what, serve) => {
    serve();
    const result = ask({ list: 'invoices', patientId: 'pat_a' });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.ownBranchesOnly).toBe(false);
  });

  it('asks nothing while there is nothing to say', () => {
    expect(ask(null).current).toEqual({ ownBranchesOnly: false, isPending: false });
    expect(get).not.toHaveBeenCalled();
  });
});
