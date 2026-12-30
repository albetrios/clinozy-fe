import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@/core/http/queryClient.ts';
import { clearAccessToken, setAccessToken } from '@/shared/auth/token.ts';
import type { AuthUser } from '@/shared/auth/types.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { readRemovalNotes } from './removal-notes.ts';
import { useDeferredRowRemoval } from './useDeferredRowRemoval.ts';

/*
 * A removal over the real HTTP client and auth service: only `fetch` and the toasts stand in.
 */
const notify = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('@/shared/notify/notify.ts', () => ({
  notify,
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));

const HERE = { organizationId: 'org_one', userId: 'usr_riya' };
const LIST = ['organization', HERE.organizationId, 'members', 'all'];
const FARIDA = { id: 'mem_a', updatedAt: 'then', joinedAt: 'joined' };

const part = (value: object) => btoa(JSON.stringify(value)).replaceAll('=', '');
const TOKEN = `${part({ alg: 'x' })}.${part({ org: 'org_one', exp: 9999999999 })}.x`;

const answer = (status: number, body: unknown = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const refused = (code: string, reason?: string) => ({
  error: { code, reason },
  meta: {},
});

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const removals = () =>
  fetchMock.mock.calls.filter(([, init]) => init.method === 'DELETE');

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

/** Confirms Farida's removal and lets its ten seconds pass. */
async function removeFarida() {
  const view = renderHook(
    () =>
      useDeferredRowRemoval<typeof FARIDA>([
        'organization',
        HERE.organizationId,
        'members',
      ]),
    { wrapper },
  );
  act(() => {
    view.result.current({
      id: FARIDA.id,
      kind: 'member',
      reason: 'not_needed',
      pendingMessage: 'Removing Farida…',
      committedMessage: 'Farida removed',
      toastId: 'remove',
      delayMs: 10_000,
    });
  });
  await act(() => vi.advanceTimersByTimeAsync(10_000));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  setAccessToken(TOKEN);
  useAuthStore.setState({ user: { id: HERE.userId } as AuthUser, isAuthenticated: true });
  useOrganizationStore.setState({ organizationId: HERE.organizationId });
  queryClient.setQueryData(LIST, [FARIDA]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearAccessToken();
  queryClient.clear();
});

describe('a removal over the real client', () => {
  it.each(['idle_timeout', 'session_expired', 'revoked'])(
    'keeps the note, and says nothing technical, when the session ended (%s)',
    async (reason) => {
      fetchMock.mockImplementation(async (url) => {
        if (url.includes('/auth/logout')) return answer(200);
        return answer(401, refused('unauthorized', reason));
      });
      await removeFarida();
      await act(() => vi.advanceTimersByTimeAsync(20_000));

      expect(readRemovalNotes(HERE)).toHaveLength(1);
      expect(notify.error).not.toHaveBeenCalled();
      expect(notify.success).not.toHaveBeenCalledWith(
        'Farida removed',
        expect.anything(),
      );
    },
  );

  it('asks again with a new key while the first request is still running (409)', async () => {
    fetchMock.mockImplementation(async (_url, init) => {
      if (init.method !== 'DELETE') {
        return answer(200, { data: { updated_at: 'then', ended_at: null }, meta: {} });
      }
      return removals().length === 1
        ? answer(409, refused('conflict_in_flight'))
        : answer(204);
    });
    await removeFarida();
    expect(readRemovalNotes(HERE)).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    const keys = removals().map(([, init]) =>
      new Headers(init.headers).get('X-Idempotency-Key'),
    );
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
    expect(notify.success).toHaveBeenCalledWith('Farida removed', { id: 'remove' });
    expect(readRemovalNotes(HERE)).toEqual([]);
  });
});
