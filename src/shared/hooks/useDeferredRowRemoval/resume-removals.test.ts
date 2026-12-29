import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

import { readRemovalNotes, type RemovalNote, saveRemovalNote } from './removal-notes.ts';
import { resumeRemovals } from './resume-removals.ts';

const notify = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock('@/shared/notify/index.ts', () => ({ notify }));
vi.mock('@/shared/notify/notify.ts', () => ({ notify, TOAST_DURATION_MS: {} }));

const write = vi.hoisted(() => ({
  removeMember: vi.fn(),
  revokeInvitation: vi.fn(),
  deleteRole: vi.fn(),
  leaveOrganization: vi.fn(),
}));
vi.mock('@/shared/api/organization-api.ts', () => write);
const read = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/core/http/api.ts', () => ({ api: read }));

const HERE = { organizationId: 'org_one', userId: 'usr_riya' };
const MINUTE = 60_000;
const SEEN = { updatedAt: 'then', joinedAt: 'joined' };
/** clinozy-be's word on a membership or role: as confirmed, but for `rest`. */
const standing = (rest: object = {}) => ({
  data: { updated_at: 'then', joined_at: 'joined', ended_at: null, ...rest },
});

const note = (id: string, minutesAgo: number, rest: Partial<RemovalNote> = {}) =>
  saveRemovalNote({
    id,
    kind: 'member',
    reason: 'not_needed',
    at: Date.now() - minutesAgo * MINUTE,
    seen: SEEN,
    ...HERE,
    ...rest,
  });
const answered = (status: number) => new HttpError('no', status, '/x', 'DELETE');

const onLeft = vi.fn();
const resume = () => resumeRemovals({ ...HERE, onLeft });

/** The browser's Web Locks: `held` names what another tab has in hand. */
const held = new Set<string>();
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  held.clear();
  for (const each of Object.values(write)) each.mockResolvedValue(undefined);
  read.get.mockResolvedValue(standing());
  onLeft.mockResolvedValue(undefined);
  vi.stubGlobal('navigator', {
    ...navigator,
    locks: {
      request: async (name: string, _options: unknown, run: (lock: unknown) => unknown) =>
        run([...held].some((id) => name.endsWith(`:${id}`)) ? null : { name }),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('resumeRemovals', () => {
  it('finishes a removal confirmed moments ago, and says so once', async () => {
    note('mem_a', 2);
    note('mem_b', 3);
    await resume();
    expect(write.removeMember).toHaveBeenCalledTimes(2);
    expect(notify.success).toHaveBeenCalledExactlyOnceWith(
      'The removal you started earlier went through.',
      expect.anything(),
    );
    expect(notify.warning).not.toHaveBeenCalled();
    expect(readRemovalNotes(HERE)).toEqual([]);
  });

  it('says nothing when the person is gone already', async () => {
    write.removeMember.mockRejectedValue(answered(404));
    note('mem_a', 2);
    await resume();
    expect(notify.success).not.toHaveBeenCalled();
    expect(notify.warning).not.toHaveBeenCalled();
    expect(readRemovalNotes(HERE)).toEqual([]);
  });

  it('never sends one from more than ten minutes ago: it tells, in one message', async () => {
    note('mem_a', 10);
    note('mem_b', 600);
    await resume();
    expect(write.removeMember).not.toHaveBeenCalled();
    expect(notify.warning).toHaveBeenCalledExactlyOnceWith(
      'A removal you started earlier did not go through. Check Users and Roles.',
      expect.anything(),
    );
    expect(readRemovalNotes(HERE)).toEqual([]);
  });

  it.each([
    ['member', standing({ ended_at: '2026-12-29T10:00:00.000Z' })],
    ['leave', standing({ updated_at: 'later', joined_at: 'again' })],
    ['role', answered(404)],
  ] as const)(
    'stays silent about an old %s that did go through: only the answer was lost',
    async (kind, answer) => {
      if (answer instanceof HttpError) read.get.mockRejectedValue(answer);
      else read.get.mockResolvedValue(answer);
      note('x', 60, { kind });
      await resume();
      expect(notify.warning).not.toHaveBeenCalled();
      expect(readRemovalNotes(HERE)).toEqual([]);
    },
  );

  it('tells when clinozy-be refuses it now, and keeps it when there is no answer', async () => {
    write.removeMember.mockRejectedValueOnce(answered(403));
    note('mem_a', 1);
    await resume();
    expect(notify.warning).toHaveBeenCalledTimes(1);
    expect(readRemovalNotes(HERE)).toEqual([]);

    write.removeMember.mockRejectedValueOnce(answered(0));
    note('mem_b', 1);
    await resume();
    expect(notify.warning).toHaveBeenCalledTimes(1);
    expect(readRemovalNotes(HERE)).toHaveLength(1);
  });

  it.each([
    ['added again', { joined_at: null }],
    ['added again and joined', { joined_at: 'again' }],
  ])('never removes a person %s since, under the same id', async (_case, now) => {
    read.get.mockResolvedValue(standing({ updated_at: 'later', ...now }));
    note('mem_a', 5);
    await resume();
    expect(write.removeMember).not.toHaveBeenCalled();
    expect(notify.warning).not.toHaveBeenCalled();
    expect(readRemovalNotes(HERE)).toEqual([]);
  });

  it.each([
    ['changed since: restored or only edited', { updated_at: 'later' }, SEEN],
    ['of which the list held no times', {}, undefined],
  ])('tells, and never sends, about one %s', async (_case, now, seen) => {
    read.get.mockResolvedValue(standing(now));
    note('mem_a', 1, { seen });
    await resume();
    expect(write.removeMember).not.toHaveBeenCalled();
    expect(notify.warning).toHaveBeenCalledTimes(1);
    expect(readRemovalNotes(HERE)).toEqual([]);
  });

  it('keeps the note when nobody can say how it stands', async () => {
    read.get.mockRejectedValue(answered(0));
    note('mem_a', 1);
    await resume();
    expect(write.removeMember).not.toHaveBeenCalled();
    expect(notify.warning).not.toHaveBeenCalled();
    expect(readRemovalNotes(HERE)).toHaveLength(1);
  });

  it('leaves last, and not before every other removal is settled', async () => {
    note('mem_me', 1, { kind: 'leave' });
    note('mem_a', 1);
    write.removeMember.mockRejectedValueOnce(answered(409));
    await resume();
    expect(write.leaveOrganization).not.toHaveBeenCalled();
    expect(readRemovalNotes(HERE)).toHaveLength(2);

    await resume();
    const [removed] = write.removeMember.mock.invocationCallOrder.slice(-1);
    const [left] = write.leaveOrganization.mock.invocationCallOrder;
    expect(removed).toBeLessThan(left ?? 0);
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it('leaves alone what another tab still has behind its Undo', async () => {
    held.add('mem_a');
    note('mem_a', 0);
    await resume();
    expect(write.removeMember).not.toHaveBeenCalled();
    expect(readRemovalNotes(HERE)).toHaveLength(1);
  });

  it('without Web Locks, waits until the other tab must be done', async () => {
    vi.stubGlobal('navigator', { ...navigator, locks: undefined });
    note('mem_a', 0);
    note('mem_b', 2);
    await resume();
    expect(write.removeMember).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ membershipId: 'mem_b' }),
    );
  });

  it('touches nothing of another clinic or another person', async () => {
    note('mem_a', 1, { organizationId: 'org_two' });
    note('mem_b', 1, { userId: 'usr_other' });
    localStorage.setItem('clinozy:removal:broken', '{');
    await resume();
    expect(write.removeMember).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(3);
  });

  it('says the note was lost for the reason "other", which is refused without one', async () => {
    note('mem_a', 1, { reason: 'other' });
    await resume();
    expect(write.removeMember).toHaveBeenCalledWith(
      expect.objectContaining({ note: expect.stringContaining('The note was lost') }),
    );
  });

  it('moves the session on after finishing a leave', async () => {
    note('mem_me', 1, { kind: 'leave' });
    await resume();
    expect(write.leaveOrganization).toHaveBeenCalledTimes(1);
    expect(onLeft).toHaveBeenCalledTimes(1);
  });
});
