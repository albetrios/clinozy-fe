import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthUser } from '@/shared/auth/types.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { unsentWork } from '@/shared/tenancy/unsent-work.ts';

import { readRemovalNotes, type RemovalKind } from './removal-notes.ts';
import {
  type DeferredRowRemovalInput,
  useDeferredRowRemoval,
} from './useDeferredRowRemoval.ts';

const notify = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('@/shared/notify/notify.ts', () => ({
  notify,
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));

const api = vi.hoisted(() => ({
  removeMember: vi.fn(),
  revokeInvitation: vi.fn(),
  deleteRole: vi.fn(),
  leaveOrganization: vi.fn(),
}));
vi.mock('@/shared/api/organization-api.ts', () => api);
const read = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/core/http/api.ts', () => ({ api: read }));

const session = vi.hoisted(() => ({
  token: null as string | null,
  claim: null as string | null,
}));
vi.mock('@/shared/auth/token.ts', () => ({
  getAccessToken: () => session.token,
  organizationClaimOf: () => session.claim,
}));

interface Row {
  id: string;
  name: string;
  updatedAt?: string;
  joinedAt?: string;
}
const CLINIC = 'org_one';
const PERSON = 'usr_riya';
const QUERY_KEY = ['organization', CLINIC, 'members'] as const;
const LIST_KEY = [...QUERY_KEY, 'list', { q: '' }] as const;
const ALL_KEY = [...QUERY_KEY, 'all'] as const;
const WINDOW_MS = 10_000;

const refusal = (status: number, reason?: string) =>
  new HttpError('refused', status, '/x', 'DELETE', reason ? { error: { reason } } : null);
/** clinozy-be's word on Ada's membership or role: as confirmed, but for `rest`. */
const standing = (rest: object = {}) => ({
  data: { updated_at: UPDATED, joined_at: JOINED, ended_at: null, ...rest },
});
const NO_ANSWER = new HttpError('Failed to fetch', 0, '/x', 'DELETE');

/** When clinozy-be last changed Ada's row, and when Ada joined. */
const UPDATED = '2026-12-01T10:00:00.000Z';
const JOINED = '2026-11-01T10:00:00.000Z';
const ADA = { id: 'a', name: 'Ada', updatedAt: UPDATED, joinedAt: JOINED };
const BOB = { id: 'b', name: 'Bob' };

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const rowIds = () =>
  (
    client.getQueryData(LIST_KEY) as { pages: { rows: Row[] }[] } | undefined
  )?.pages.flatMap((page) => page.rows.map((row) => row.id)) ?? [];
const flatIds = () =>
  (client.getQueryData(ALL_KEY) as Row[] | undefined)?.map((row) => row.id) ?? [];
const notes = () => readRemovalNotes({ organizationId: CLINIC, userId: PERSON });

const setup = () => renderHook(() => useDeferredRowRemoval<Row>(QUERY_KEY), { wrapper });
type View = ReturnType<typeof setup>;

function remove(
  view: View,
  id: string,
  input: Partial<DeferredRowRemovalInput> & { kind?: RemovalKind } = {},
) {
  act(() => {
    view.result.current({
      id,
      kind: 'member',
      reason: 'not_needed',
      pendingMessage: `Removing ${id}…`,
      committedMessage: `${id} removed`,
      toastId: `remove-${id}`,
      delayMs: WINDOW_MS,
      ...input,
    });
  });
}

/** Presses Undo on the pending toast of `id`. */
function undo(id: string) {
  const call = notify.success.mock.calls.findLast(
    ([message]) => message === `Removing ${id}…`,
  ) as [string, { action: { onClick: () => void } }];
  act(() => call[1].action.onClick());
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const saidRemoved = (id: string) =>
  notify.success.mock.calls.some(([message]) => message === `${id} removed`);

/** `pagehide`, as a close, a reload or a page kept for "Back" fires it. */
const hidePage = () => window.dispatchEvent(new Event('pagehide'));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  localStorage.clear();
  session.token = 'token';
  session.claim = CLINIC;
  for (const write of Object.values(api)) write.mockResolvedValue(undefined);
  read.get.mockResolvedValue(standing());
  useAuthStore.setState({ user: { id: PERSON } as AuthUser });
  useOrganizationStore.setState({ organizationId: CLINIC });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(LIST_KEY, {
    pageParams: [undefined],
    pages: [{ rows: [ADA, BOB] }],
  });
  client.setQueryData(ALL_KEY, [ADA, BOB, { id: 'c', name: 'Cy' }]);
});

afterEach(async () => {
  // Whatever a test left behind its Undo is answered, so no removal leaks into the next one.
  for (const write of Object.values(api)) write.mockResolvedValue(undefined);
  await vi.advanceTimersByTimeAsync(WINDOW_MS * 2);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useDeferredRowRemoval — the Undo window', () => {
  it('takes the row out at once, sends after the window, and says "removed" once answered', async () => {
    const answer = Promise.withResolvers<void>();
    api.removeMember.mockReturnValue(answer.promise);
    const view = setup();
    remove(view, 'a', { reason: 'other', note: 'Moved away' });

    expect(rowIds()).toEqual(['b']);
    expect(flatIds()).toEqual(['b', 'c']);
    await pass(WINDOW_MS - 1);
    expect(api.removeMember).not.toHaveBeenCalled();

    await pass(1);
    expect(api.removeMember).toHaveBeenCalledExactlyOnceWith({
      membershipId: 'a',
      reason: 'other',
      note: 'Moved away',
    });
    expect(notify.loading).toHaveBeenCalledWith('Removing a…', { id: 'remove-a' });
    expect(saidRemoved('a')).toBe(false);

    answer.resolve();
    await pass(0);
    expect(saidRemoved('a')).toBe(true);
    expect(rowIds()).toEqual(['b']);
  });

  it.each<[RemovalKind, keyof typeof api, unknown[]]>([
    ['invitation', 'revokeInvitation', ['a']],
    ['role', 'deleteRole', [{ roleId: 'a', reason: 'not_needed', note: undefined }]],
    ['leave', 'leaveOrganization', []],
  ])('sends a removal of kind %s with %s', async (kind, write, sent) => {
    remove(setup(), 'a', { kind });
    await pass(WINDOW_MS);
    expect(api[write]).toHaveBeenCalledExactlyOnceWith(...sent);
  });

  it('sends nothing on Undo: the row is back where it was, and nothing stays noted', async () => {
    const view = setup();
    remove(view, 'b');
    expect(notes()).toHaveLength(1);
    undo('b');

    expect(rowIds()).toEqual(['a', 'b']);
    expect(flatIds()).toEqual(['a', 'b', 'c']);
    expect(notes()).toEqual([]);
    hidePage();
    view.unmount();
    await pass(WINDOW_MS * 2);
    expect(api.removeMember).not.toHaveBeenCalled();
  });

  it.each([
    ['schedule order', ['a', 'b']],
    ['reverse order', ['b', 'a']],
  ])('restores both overlapping removals undone in %s', (_order, undone) => {
    const view = setup();
    remove(view, 'a');
    remove(view, 'b');
    expect(rowIds()).toEqual([]);
    for (const id of undone) undo(id);
    expect(rowIds()).toEqual(['a', 'b']);
  });

  it('never duplicates a row the list already has back', () => {
    const view = setup();
    remove(view, 'b');
    client.setQueryData(ALL_KEY, [ADA, BOB]);
    undo('b');
    expect(flatIds()).toEqual(['a', 'b']);
  });

  it('cancels a list read in flight before patching the cache', () => {
    const cancelQueries = vi.spyOn(client, 'cancelQueries');
    remove(setup(), 'a');
    expect(cancelQueries).toHaveBeenCalledWith({ queryKey: QUERY_KEY });
  });
});

describe('useDeferredRowRemoval — one request per row', () => {
  it('restarts the window when the same row is confirmed again, and sends once', async () => {
    const view = setup();
    remove(view, 'a');
    await pass(WINDOW_MS - 1_000);
    remove(view, 'a');
    await pass(WINDOW_MS - 1);
    expect(api.removeMember).not.toHaveBeenCalled();
    await pass(WINDOW_MS);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
  });

  it('sends nothing more for a row whose removal is on its way — from any screen', async () => {
    const answer = Promise.withResolvers<void>();
    api.removeMember.mockReturnValue(answer.promise);
    const list = setup();
    remove(list, 'a');
    list.unmount();
    const drawer = setup();
    remove(drawer, 'a');
    drawer.unmount();
    hidePage();
    await pass(WINDOW_MS * 2);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    answer.resolve();
    await pass(0);
  });
});

describe('useDeferredRowRemoval — the screen goes (bug 31)', () => {
  it('sends every pending removal at once when the owner unmounts, and cancels none', async () => {
    const view = setup();
    remove(view, 'a');
    remove(view, 'b');
    view.unmount();

    expect(api.removeMember).toHaveBeenCalledTimes(2);
    await pass(0);
    expect(notify.info).not.toHaveBeenCalled();
    expect(saidRemoved('a') && saidRemoved('b')).toBe(true);
    expect(rowIds()).toEqual([]);
    expect(notes()).toEqual([]);
  });

  it('keeps a leave behind its full Undo when the screen goes (bug 206: Settings closed)', async () => {
    const view = setup();
    remove(view, 'a', { kind: 'leave' });
    await pass(2_000);
    view.unmount();
    await pass(WINDOW_MS - 2_001);
    expect(api.leaveOrganization).not.toHaveBeenCalled();
    expect(notes()).toHaveLength(1);
    await pass(1);
    expect(api.leaveOrganization).toHaveBeenCalledTimes(1);
  });

  it('undoes a leave after its screen has gone, and sends nothing', async () => {
    const view = setup();
    remove(view, 'a', { kind: 'leave' });
    await pass(2_000);
    view.unmount();
    await pass(3_000);
    undo('a');
    await pass(WINDOW_MS * 2);
    expect(api.leaveOrganization).not.toHaveBeenCalled();
    expect(notes()).toEqual([]);
    expect(rowIds()).toEqual(['a', 'b']);
  });

  it('still sends a leave whose screen has gone when the person signs out or switches', async () => {
    const view = setup();
    remove(view, 'a', { kind: 'leave' });
    view.unmount();
    expect(api.leaveOrganization).not.toHaveBeenCalled();
    await unsentWork.sendHeld?.();
    expect(api.leaveOrganization).toHaveBeenCalledTimes(1);
    expect(notes()).toEqual([]);
  });

  it('tells a refusal after the unmount, and puts the row back', async () => {
    api.removeMember.mockRejectedValue(refusal(403, 'missing_permission'));
    const view = setup();
    remove(view, 'a');
    view.unmount();
    await pass(0);

    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(saidRemoved('a')).toBe(false);
    expect(rowIds()).toEqual(['a', 'b']);
    expect(flatIds()).toEqual(['a', 'b', 'c']);
    expect(notes()).toEqual([]);
  });

  it('sends when the list becomes another one, not on a mere re-render', async () => {
    const view = renderHook(
      ({ clinic }) => useDeferredRowRemoval<Row>(['organization', clinic, 'members']),
      { wrapper, initialProps: { clinic: CLINIC } },
    );
    remove(view, 'a');
    view.rerender({ clinic: CLINIC });
    expect(api.removeMember).not.toHaveBeenCalled();
    view.rerender({ clinic: 'org_two' });
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    await pass(0);
  });
});

describe('useDeferredRowRemoval — the page goes (bug 31)', () => {
  it('sends in the very task of `pagehide`: the page has no later one', async () => {
    remove(setup(), 'a');
    hidePage();
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    await pass(0);
  });

  it('keeps the Undo when the tab is only hidden', async () => {
    const view = setup();
    remove(view, 'a');
    document.dispatchEvent(new Event('visibilitychange'));
    await pass(1_000);
    expect(api.removeMember).not.toHaveBeenCalled();
    undo('a');
    expect(rowIds()).toEqual(['a', 'b']);
  });

  it('asks again after a page kept for "Back" lost its answer, and shows the truth', async () => {
    api.removeMember.mockRejectedValueOnce(NO_ANSWER).mockRejectedValueOnce(refusal(404));
    remove(setup(), 'a');
    hidePage();
    await pass(10_000);
    expect(api.removeMember).toHaveBeenCalledTimes(2);
    expect(saidRemoved('a')).toBe(true);
    expect(notify.error).not.toHaveBeenCalled();
  });
});

describe('useDeferredRowRemoval — a clinic switch and a sign-out (bug 31)', () => {
  it('sends what waits under the token of now, and resolves once it is answered', async () => {
    expect(unsentWork.sendHeld?.()).toBeNull();
    const answer = Promise.withResolvers<void>();
    api.removeMember.mockReturnValue(answer.promise);
    remove(setup(), 'a');

    const settled = vi.fn();
    void unsentWork.sendHeld?.()?.then(settled);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    await pass(0);
    expect(settled).not.toHaveBeenCalled();
    answer.resolve();
    await pass(0);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('never sends under another clinic’s token: it stays noted for its own clinic', async () => {
    const view = setup();
    remove(view, 'a');
    session.claim = 'org_two';
    view.unmount();
    hidePage();
    await pass(WINDOW_MS);
    expect(api.removeMember).not.toHaveBeenCalled();
    expect(saidRemoved('a')).toBe(false);
    expect(notes()).toHaveLength(1);
  });

  it('stops asking again once the tab is in another clinic, or signed out', async () => {
    api.removeMember.mockRejectedValue(NO_ANSWER);
    const view = setup();
    remove(view, 'a');
    remove(view, 'b');
    view.unmount();
    await pass(0);
    expect(api.removeMember).toHaveBeenCalledTimes(2);
    session.token = null;
    await pass(60_000);
    expect(api.removeMember).toHaveBeenCalledTimes(2);
    expect(notes()).toHaveLength(2);
  });

  it('runs what follows a leave after its timer, never after a switch or a sign-out sent it', async () => {
    const afterRemoved = vi.fn().mockResolvedValue(undefined);
    const view = setup();
    remove(view, 'a', { kind: 'leave', afterRemoved });
    await pass(WINDOW_MS);
    expect(afterRemoved).toHaveBeenCalledTimes(1);

    remove(view, 'b', { kind: 'leave', afterRemoved });
    await unsentWork.sendHeld?.();
    await pass(0);
    expect(api.leaveOrganization).toHaveBeenCalledTimes(2);
    expect(afterRemoved).toHaveBeenCalledTimes(1);
  });

  it('sends a removal confirmed inside a leave’s window first, and leaves after its answer', async () => {
    const answer = Promise.withResolvers<void>();
    api.removeMember.mockReturnValue(answer.promise);
    const view = setup();
    remove(view, 'b', { kind: 'leave' });
    await pass(3_000);
    remove(view, 'a');
    await pass(7_000);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    expect(api.leaveOrganization).not.toHaveBeenCalled();

    answer.resolve();
    await pass(0);
    expect(api.leaveOrganization).toHaveBeenCalledTimes(1);
    expect(saidRemoved('a') && saidRemoved('b')).toBe(true);
  });

  it('leaves in the very task of `pagehide` when nothing else waits', async () => {
    remove(setup(), 'a', { kind: 'leave' });
    hidePage();
    expect(api.leaveOrganization).toHaveBeenCalledTimes(1);
    await pass(0);
  });

  it('tells a follow-up under way that a switch has taken over', async () => {
    const moved = Promise.withResolvers<void>();
    let isCurrent = () => true;
    remove(setup(), 'a', {
      kind: 'leave',
      afterRemoved: (current) => {
        isCurrent = current;
        return moved.promise;
      },
    });
    await pass(WINDOW_MS);
    expect(isCurrent()).toBe(true);
    void unsentWork.sendHeld?.();
    expect(isCurrent()).toBe(false);
    moved.resolve();
    await pass(0);
  });
});

describe('useDeferredRowRemoval — what clinozy-be answers', () => {
  it.each([
    ['member', 404],
    ['role', 404],
    ['leave', 404],
  ] as const)('counts a %s answered %i as done', async (kind, status) => {
    for (const write of Object.values(api)) write.mockRejectedValue(refusal(status));
    remove(setup(), 'a', { kind });
    await pass(WINDOW_MS);
    expect(saidRemoved('a')).toBe(true);
    expect(notify.error).not.toHaveBeenCalled();
    expect(rowIds()).toEqual(['b']);
    expect(notes()).toEqual([]);
  });

  it.each([
    ['member', 'removeMember'],
    ['invitation', 'revokeInvitation'],
    ['role', 'deleteRole'],
    ['leave', 'leaveOrganization'],
  ] as const)('asks again after a 409 on a %s: busy is not gone', async (kind, write) => {
    api[write].mockRejectedValueOnce(refusal(409));
    remove(setup(), 'a', { kind });
    await pass(WINDOW_MS);
    expect(saidRemoved('a')).toBe(false);
    expect(notes()).toHaveLength(1);

    await pass(10_000);
    expect(api[write]).toHaveBeenCalledTimes(2);
    expect(saidRemoved('a')).toBe(true);
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('refuses to call a role deleted that somebody holds (409 role_has_members)', async () => {
    api.deleteRole.mockRejectedValue(refusal(409, 'role_has_members'));
    remove(setup(), 'a', { kind: 'role' });
    await pass(WINDOW_MS);
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(saidRemoved('a')).toBe(false);
    expect(rowIds()).toEqual(['a', 'b']);
  });

  it.each([
    ['is done when the invited person is gone', '2026-12-29T10:00:00.000Z', true],
    ['is refused when they accepted meanwhile', null, false],
  ])('a 404 on an invitation %s', async (_case, endedAt, isRemoved) => {
    api.revokeInvitation.mockRejectedValue(refusal(404));
    read.get.mockResolvedValue(standing({ ended_at: endedAt }));
    remove(setup(), 'a', { kind: 'invitation' });
    await pass(WINDOW_MS);
    expect(saidRemoved('a')).toBe(isRemoved);
    expect(notify.error).toHaveBeenCalledTimes(isRemoved ? 0 : 1);
    expect(rowIds()).toEqual(isRemoved ? ['b'] : ['a', 'b']);
  });

  it('keeps saying "Removing…" without internet, and sends as soon as it is back', async () => {
    api.removeMember.mockRejectedValueOnce(NO_ANSWER);
    remove(setup(), 'a');
    await pass(WINDOW_MS);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    expect(notes()).toHaveLength(1);
    expect(notify.error).not.toHaveBeenCalled();
    expect(notify.dismiss).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('online'));
    await pass(0);
    expect(api.removeMember).toHaveBeenCalledTimes(2);
    expect(saidRemoved('a')).toBe(true);
    expect(notes()).toEqual([]);
  });

  it('never asks again for a person added back meanwhile, under the same id', async () => {
    api.removeMember.mockRejectedValueOnce(NO_ANSWER);
    read.get.mockResolvedValue(standing({ updated_at: 'later', joined_at: null }));
    remove(setup(), 'a');
    await pass(WINDOW_MS + 10_000);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    // The first request did its work; the list then shows the person invited again.
    expect(saidRemoved('a')).toBe(true);
    expect(notes()).toEqual([]);
  });

  it('puts the row back when it changed meanwhile and nobody can tell how', async () => {
    api.removeMember.mockRejectedValueOnce(NO_ANSWER);
    read.get.mockResolvedValue(standing({ updated_at: 'later' }));
    remove(setup(), 'a');
    await pass(WINDOW_MS + 10_000);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    expect(notify.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Someone else saved this meanwhile'),
    );
    expect(rowIds()).toEqual(['a', 'b']);
  });

  it('asks again when the look-up behind an invitation’s 404 fails', async () => {
    api.revokeInvitation.mockRejectedValue(refusal(404));
    read.get.mockRejectedValueOnce(refusal(429));
    remove(setup(), 'a', { kind: 'invitation' });
    await pass(WINDOW_MS);
    expect(saidRemoved('a')).toBe(false);
    expect(notify.error).not.toHaveBeenCalled();
    expect(notes()).toHaveLength(1);

    read.get.mockResolvedValue(standing({ ended_at: '2026-12-29T10:00:00.000Z' }));
    await pass(10_000);
    expect(saidRemoved('a')).toBe(true);
  });

  it('gives up after ten minutes: the row is back, and the person is told', async () => {
    api.removeMember.mockRejectedValue(NO_ANSWER);
    remove(setup(), 'a');
    await pass(11 * 60_000);
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(rowIds()).toEqual(['a', 'b']);
    expect(notes()).toEqual([]);
  });
});

describe('useDeferredRowRemoval — the note on the device', () => {
  it('keeps ids, a reason code and a time — no name, no words of the person', async () => {
    remove(setup(), 'a', { reason: 'other', note: 'Farida stole the lipstick' });
    expect(notes()).toEqual([
      {
        id: 'a',
        kind: 'member',
        reason: 'other',
        organizationId: CLINIC,
        userId: PERSON,
        at: Date.now(),
        seen: { updatedAt: UPDATED, joinedAt: JOINED },
      },
    ]);
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Farida|Removing/);
    await pass(WINDOW_MS);
    expect(notes()).toEqual([]);
  });

  it('works the same where the device has no storage', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const view = setup();
    remove(view, 'a');
    view.unmount();
    await pass(0);
    expect(api.removeMember).toHaveBeenCalledTimes(1);
    expect(saidRemoved('a')).toBe(true);
    vi.restoreAllMocks();
  });
});
