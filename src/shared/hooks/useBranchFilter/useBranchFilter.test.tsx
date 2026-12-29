import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as branchesApi from '@/shared/api/app/branches-api.ts';
import * as preferencesApi from '@/shared/api/app/preferences-api.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';

import { useBranchFilter } from './useBranchFilter.ts';

const branch = (id: string): branchesApi.BranchOption => ({
  id,
  name: id,
  tone: 'mint',
  isMain: id === 'brn_vesu',
  opensAt: '09:00',
  closesAt: '20:00',
  workingDays: [],
  reviewLink: null,
});
const [VESU, ADAJAN, KATARGAM] = ['brn_vesu', 'brn_adajan', 'brn_katargam'];

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

const open = vi.spyOn(branchesApi, 'fetchActiveBranches');
const saved = vi.spyOn(preferencesApi, 'fetchMyPreferences');

/** The filter over these open branches and this saved choice, once both are read. */
async function filterOf(openIds: string[], branchFilter: string[]) {
  open.mockResolvedValue(openIds.map(branch));
  saved.mockResolvedValue({ ...preferencesApi.DEFAULT_APP_PREFERENCES, branchFilter });
  const view = renderHook(() => useBranchFilter(), { wrapper });
  await waitFor(() => expect(view.result.current.isPending).toBe(false));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  return view;
}

beforeEach(() => {
  signInTestMember();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => client.clear());

describe('useBranchFilter (bug 29)', () => {
  it('is the picked branches while they are open', async () => {
    const { result } = await filterOf([VESU, ADAJAN, KATARGAM], [ADAJAN, KATARGAM]);
    expect(result.current.branchIds).toEqual([ADAJAN, KATARGAM]);
  });

  it('forgets a closed branch: every branch when it was the only one picked', async () => {
    const { result } = await filterOf([VESU, KATARGAM], [ADAJAN]);
    expect(result.current.branchIds).toEqual([]);
  });

  it('keeps the picked branch that is still open', async () => {
    const { result } = await filterOf([VESU, KATARGAM], [ADAJAN, KATARGAM]);
    expect(result.current.branchIds).toEqual([KATARGAM]);
  });

  it('is every branch once each open one is picked: no picker is left to change it', async () => {
    const { result } = await filterOf([VESU], [VESU]);
    expect(result.current.branchIds).toEqual([]);
  });

  it('is pending until the open branches answer: the saved choice may name a closed one', async () => {
    let answer: (branches: branchesApi.BranchOption[]) => void = () => {};
    open.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    saved.mockResolvedValue({
      ...preferencesApi.DEFAULT_APP_PREFERENCES,
      branchFilter: [ADAJAN],
    });
    const { result } = renderHook(() => useBranchFilter(), { wrapper });
    await waitFor(() => expect(result.current.branchIds).toEqual([ADAJAN]));
    expect(result.current.isPending).toBe(true);
    act(() => answer([VESU, KATARGAM].map(branch)));
    await waitFor(() =>
      expect(result.current).toEqual({ branchIds: [], isPending: false }),
    );
  });

  it('follows a branch that closes while the room is open', async () => {
    const { result } = await filterOf([VESU, ADAJAN], [ADAJAN]);
    expect(result.current.branchIds).toEqual([ADAJAN]);
    open.mockResolvedValue([branch(VESU)]);
    await act(() =>
      client.invalidateQueries({ queryKey: branchesApi.branchQueryKeys.all }),
    );
    await waitFor(() => expect(result.current.branchIds).toEqual([]));
  });

  it('keeps the saved choice while the open branches cannot be read', async () => {
    saved.mockResolvedValue({
      ...preferencesApi.DEFAULT_APP_PREFERENCES,
      branchFilter: [ADAJAN],
    });
    open.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useBranchFilter(), { wrapper });
    await waitFor(() => expect(result.current.branchIds).toEqual([ADAJAN]));
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });
});
