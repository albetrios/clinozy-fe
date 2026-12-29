import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { unsentWork } from '@/shared/tenancy/unsent-work.ts';

const { changeRolePermissions, getRolePermissions, replaceRolePermissions, notify } =
  vi.hoisted(() => ({
    replaceRolePermissions: vi.fn(),
    notify: { success: vi.fn(), error: vi.fn() },
    changeRolePermissions: vi.fn(),
    getRolePermissions: vi.fn(),
  }));
vi.mock('@/shared/api/organization-api.ts', () => ({
  changeRolePermissions,
  getRolePermissions,
  replaceRolePermissions,
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify }));

import { useRolePermissions, useRolePermissionWrites } from './useRoles.ts';

const ROLE = 'rol_aaaaaaaaaaaaaaaaaaaaa';
type Change = { add: string[]; remove: string[] };

let client: QueryClient;
let stored: string[];
let answers: (() => void)[];

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Roles & access as a visit of it: the role's codes and what writes them. */
const visit = () =>
  renderHook(
    () => ({ codes: useRolePermissions(ROLE).data, ...useRolePermissionWrites(ROLE) }),
    { wrapper },
  );

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stored = ['payment:read'];
  answers = [];
  getRolePermissions.mockImplementation(() => Promise.resolve([...stored]));
  changeRolePermissions.mockImplementation(
    (_id: string, { add, remove }: Change) =>
      new Promise((resolve) => {
        answers.push(() => {
          stored = [...stored.filter((code) => !remove.includes(code)), ...add];
          resolve([...stored]);
        });
      }),
  );
  useOrganizationStore.setState({ organizationId: 'org_aaaaaaaaaaaaaaaaaaaaa' });
});

afterEach(() => {
  useOrganizationStore.getState().clearOrganization();
});

describe('useRolePermissionWrites', () => {
  it('keeps the order of ticks made before leaving the page and after coming back', async () => {
    const first = visit();
    await waitFor(() => expect(first.result.current.codes).toEqual(['payment:read']));
    act(() => first.result.current.change({ add: ['task:read'], remove: [] }));
    await waitFor(() => expect(answers).toHaveLength(1));
    first.unmount();

    const second = visit();
    // The tick still on its way shows, though the server's list does not have it yet.
    await waitFor(() => expect(getRolePermissions).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(second.result.current.codes).toEqual(['payment:read', 'task:read']),
    );
    act(() => second.result.current.change({ add: [], remove: ['task:read'] }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(answers).toHaveLength(1);
    answers[0]?.();
    await waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.();
    await waitFor(() => expect(stored).toEqual(['payment:read']));
    await waitFor(() => expect(second.result.current.codes).toEqual(['payment:read']));
  });

  it('sends every tick still waiting its turn when the session or the clinic goes', async () => {
    const { result } = visit();
    await waitFor(() => expect(result.current.codes).toEqual(['payment:read']));
    act(() => {
      result.current.change({ add: ['task:read'], remove: [] });
      result.current.change({ add: ['lead:read'], remove: [] });
      result.current.change({ add: [], remove: ['lead:read'] });
      result.current.change({ add: [], remove: ['payment:read'] });
    });
    await waitFor(() => expect(changeRolePermissions).toHaveBeenCalledTimes(1));

    act(() => unsentWork.hurry?.());

    // One request beside the one on its way; of two ticks of one box, the last one counts.
    await waitFor(() =>
      expect(changeRolePermissions.mock.calls.map(([, change]) => change)).toEqual([
        { add: ['task:read'], remove: [] },
        { add: [], remove: ['lead:read', 'payment:read'] },
      ]),
    );
    act(() => {
      for (const answer of answers) answer();
    });
    await waitFor(() => expect(result.current.codes).toEqual(['task:read']));
  });

  it('still waits for the request on its way where both decide the same box', async () => {
    const { result } = visit();
    await waitFor(() => expect(result.current.codes).toEqual(['payment:read']));
    act(() => {
      result.current.change({ add: ['task:read'], remove: [] });
      result.current.change({ add: [], remove: ['task:read'] });
    });
    await waitFor(() => expect(answers).toHaveLength(1));

    act(() => unsentWork.hurry?.());
    await Promise.resolve();
    expect(changeRolePermissions).toHaveBeenCalledTimes(1);

    act(() => answers[0]?.());
    await waitFor(() => expect(answers).toHaveLength(2));
    act(() => answers[1]?.());
    await waitFor(() => expect(result.current.codes).toEqual(['payment:read']));
    expect(stored).toEqual(['payment:read']);
  });

  it('puts all of them back when the one request is refused, never a part in silence', async () => {
    const { result } = visit();
    await waitFor(() => expect(result.current.codes).toEqual(['payment:read']));
    act(() => {
      result.current.change({ add: ['task:read'], remove: [] });
      result.current.change({ add: ['lead:read'], remove: [] });
      result.current.replace(['chat:read']).catch(() => undefined);
    });
    await waitFor(() => expect(answers).toHaveLength(1));
    replaceRolePermissions.mockRejectedValue(new Error('refused'));

    act(() => unsentWork.hurry?.());
    act(() => answers[0]?.());

    // The copy after them decides everything: sent once the first tick is answered, and refused.
    await waitFor(() =>
      expect(replaceRolePermissions).toHaveBeenCalledExactlyOnceWith(ROLE, ['chat:read']),
    );
    await waitFor(() =>
      expect(result.current.codes).toEqual(['payment:read', 'task:read']),
    );
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
  });

  it('sends no tick twice when the clinic changes twice before the first answer', async () => {
    const { result } = visit();
    await waitFor(() => expect(result.current.codes).toEqual(['payment:read']));
    act(() => {
      result.current.change({ add: ['task:read'], remove: [] });
      result.current.change({ add: [], remove: ['task:read'] });
    });
    await waitFor(() => expect(answers).toHaveLength(1));

    act(() => unsentWork.hurry?.());
    act(() => unsentWork.hurry?.());
    act(() => answers[0]?.());
    await waitFor(() => expect(answers).toHaveLength(2));
    act(() => answers[1]?.());

    await waitFor(() => expect(result.current.codes).toEqual(['payment:read']));
    expect(changeRolePermissions).toHaveBeenCalledTimes(2);
  });

  it('holds a tick made after that until every request before it is answered', async () => {
    const { result } = visit();
    await waitFor(() => expect(result.current.codes).toEqual(['payment:read']));
    act(() => {
      result.current.change({ add: ['task:read'], remove: [] });
      result.current.change({ add: ['lead:read'], remove: [] });
    });
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() => unsentWork.hurry?.());
    await waitFor(() => expect(answers).toHaveLength(2));
    act(() => result.current.change({ add: [], remove: ['task:read'] }));

    // The second is answered first: the slow first one is still out, so the last tick waits.
    await act(async () => {
      answers[1]?.();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(changeRolePermissions).toHaveBeenCalledTimes(2);
    act(() => answers[0]?.());
    await waitFor(() => expect(answers).toHaveLength(3));
    act(() => answers[2]?.());
    await waitFor(() => expect(stored).toEqual(['payment:read', 'lead:read']));
  });
});
