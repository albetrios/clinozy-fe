import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppBranch } from '@/shared/api/app/branches-contracts.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import {
  appBranch,
  branchWireRow,
  TEST_BRANCH_ID,
} from '@/tests/utils/branch-doubles.ts';

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));
vi.mock('@/shared/api/app/users-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllMembers: vi.fn(async () => []),
}));
vi.mock('@/core/http/api.ts', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import { api } from '@/core/http/api.ts';
import { fetchAllMembers } from '@/shared/api/app/users-api.ts';
import type { Member } from '@/shared/api/organization-contracts.ts';

import { branchFormOf, type BranchFormValues, emptyBranchForm } from './branch-form.ts';
import { useBranchSave } from './use-branch-save.ts';

const NISHA = 'mem_nisha0000000000000000';
const ARJUN = 'mem_arjun0000000000000000';

/** When someone else saved the branch. */
const LATER = '2026-09-03T05:00:00.000Z';

const refusal = (status: number, error: Record<string, unknown>) =>
  new HttpError(`HTTP ${status}`, status, '/api/v1/app/branches', 'POST', { error });

const validation = (field: string, message: string) =>
  refusal(400, { type: 'validation_error', errors: [{ field, message }] });

/** A new branch, Vesu, filled in as the drawer would. */
const newVesu = (patch: Partial<BranchFormValues> = {}): BranchFormValues => ({
  ...emptyBranchForm({
    branchCount: 2,
    main: { city: 'Surat', state: 'Gujarat' },
    selfMembershipId: NISHA,
  }),
  name: '  Vesu ',
  addressLine1: '12, Ocean Arcade',
  area: 'Vesu',
  pin: '395007',
  phone: '9876543210',
  email: 'vesu@clinic.com',
  ...patch,
});

describe('useBranchSave — the branch drawer’s save', () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  function render({
    branch = null,
    values,
    before = [],
  }: {
    branch?: AppBranch | null;
    values: BranchFormValues;
    before?: string[];
  }) {
    const onStep = vi.fn();
    const onDone = vi.fn();
    const edited = branch ? { branch, teamIds: before } : null;
    const view = renderHook(
      () => {
        const form = useForm<BranchFormValues>({ defaultValues: values });
        return {
          form,
          drawer: useBranchSave({
            form,
            edited,
            members: [],
            presetOf: () => null,
            onStep,
            onDone,
          }),
        };
      },
      { wrapper },
    );
    return { ...view, onStep, onDone };
  }

  beforeEach(() => {
    signInTestMember();
    client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    for (const method of ['post', 'patch', 'put'] as const)
      vi.mocked(api[method]).mockReset();
    vi.mocked(api.put).mockResolvedValue({ data: undefined } as never);
    for (const fn of Object.values(notifyMock)) fn.mockReset();
  });
  afterEach(() => client.clear());

  describe('checks before anything is sent', () => {
    it('asks for a six-digit PIN on the first step', async () => {
      const { result, onStep } = render({ values: newVesu({ pin: '3950' }) });
      await act(() => result.current.drawer.save());
      expect(result.current.form.getFieldState('pin').error?.message).toBe(
        'PIN code needs 6 digits',
      );
      expect(onStep).toHaveBeenCalledWith('place');
      expect(notifyMock.warning).toHaveBeenCalledWith('PIN code needs 6 digits');
    });

    it('asks for a ten-digit phone, then an email that reads as one, on Contact', async () => {
      const shortPhone = render({ values: newVesu({ phone: '98765' }) });
      await act(() => shortPhone.result.current.drawer.save());
      expect(shortPhone.onStep).toHaveBeenCalledWith('contact');
      expect(notifyMock.warning).toHaveBeenLastCalledWith('Phone needs 10 digits');

      const badEmail = render({ values: newVesu({ email: 'vesu@' }) });
      await act(() => badEmail.result.current.drawer.save());
      expect(badEmail.onStep).toHaveBeenCalledWith('contact');
      expect(notifyMock.warning).toHaveBeenLastCalledWith('Enter a valid email address');

      expect(api.post).not.toHaveBeenCalled();
    });

    it('lets an empty PIN, phone and email through to the server', async () => {
      vi.mocked(api.post).mockResolvedValue({ data: branchWireRow() } as never);
      const { result } = render({ values: newVesu({ pin: '', phone: '', email: '' }) });
      await act(() => result.current.drawer.save());
      expect(notifyMock.warning).not.toHaveBeenCalled();
      expect(api.post).toHaveBeenCalledOnce();
    });
  });

  describe('the write', () => {
    it('adds a new branch with its team in one POST, under an idempotency key', async () => {
      vi.mocked(api.post).mockResolvedValue({ data: branchWireRow() } as never);
      const { result, onDone } = render({ values: newVesu({ teamIds: [NISHA, ARJUN] }) });

      await act(() => result.current.drawer.save());

      expect(api.post).toHaveBeenCalledWith('/app/branches', {
        body: expect.objectContaining({
          name: 'Vesu',
          postal_code: '395007',
          phone: '+919876543210',
          is_active: true,
          membership_ids: [NISHA, ARJUN],
        }),
        idempotencyKey: expect.any(String),
      });
      expect(api.put).not.toHaveBeenCalled();
      expect(onDone).toHaveBeenCalledWith({ kind: 'added', name: 'Vesu' });
    });

    it('saves an edit with the read’s updated_at — the team untouched, so not written', async () => {
      const branch = appBranch();
      vi.mocked(api.patch).mockResolvedValue({
        data: branchWireRow({ name: 'Vesu West' }),
      } as never);
      const { result, onDone } = render({
        branch,
        values: { ...branchFormOf(branch, [NISHA]), name: 'Vesu West' },
        before: [NISHA],
      });

      await act(() => result.current.drawer.save());

      expect(api.put).not.toHaveBeenCalled();
      expect(api.patch).toHaveBeenCalledWith('/app/branches/{branch_id}', {
        params: { branch_id: TEST_BRANCH_ID },
        body: expect.objectContaining({
          name: 'Vesu West',
          expected_updated_at: '2026-09-02T05:00:00.000Z',
        }),
        idempotencyKey: expect.any(String),
      });
      expect(onDone).toHaveBeenCalledWith({ kind: 'saved', name: 'Vesu West' });
    });

    describe('a changed team (in the branch’s own request)', () => {
      /** clinozy-be: a branch and its team, written together or not at all. */
      const server = (team: string[]) => {
        const state = {
          team,
          stamp: '2026-09-02T05:00:00.000Z',
          invited: [] as string[],
          branch: {} as Record<string, unknown>,
        };
        const row = () => branchWireRow({ updated_at: state.stamp, ...state.branch });
        vi.mocked(api.get).mockImplementation((path: string) =>
          Promise.resolve({ data: path === '/app/branches' ? [row()] : [] } as never),
        );
        vi.mocked(fetchAllMembers).mockImplementation(async () =>
          state.team.map(
            (id) =>
              ({
                id,
                status: state.invited.includes(id) ? 'invited' : 'active',
                branchIds: [TEST_BRANCH_ID],
              }) as unknown as Member,
          ),
        );
        vi.mocked(api.patch).mockImplementation((async (
          _path: string,
          { body }: { body: Record<string, unknown> & { membership_ids?: string[] } },
        ) => {
          const { membership_ids, expected_updated_at, ...fields } = body;
          if (expected_updated_at !== state.stamp) {
            throw refusal(409, { reason: 'record_changed' });
          }
          state.team = membership_ids ?? state.team;
          state.branch = fields;
          state.stamp = LATER;
          return { data: row() };
        }) as never);
        return state;
      };
      const change = (before = [NISHA], after = [ARJUN]) => {
        const branch = appBranch();
        return render({ branch, values: branchFormOf(branch, after), before });
      };
      /** The next save lands, and its answer is lost on the way back. */
      const loseNextAnswer = () => {
        const landed = vi.mocked(api.patch).getMockImplementation();
        vi.mocked(api.patch).mockImplementationOnce((async (...args: [never, never]) => {
          await landed?.(...args);
          throw new HttpError('Failed to fetch', 0, '/app/branches', 'PATCH');
        }) as never);
      };

      it('sends the whole set with the branch, against the version read', async () => {
        const state = server([NISHA]);
        const { result, onDone } = change();

        await act(() => result.current.drawer.save());

        expect(api.put).not.toHaveBeenCalled();
        expect(vi.mocked(api.patch).mock.lastCall?.[1]).toMatchObject({
          body: {
            membership_ids: [ARJUN],
            expected_updated_at: '2026-09-02T05:00:00.000Z',
          },
        });
        expect(state.team).toEqual([ARJUN]);
        expect(onDone).toHaveBeenCalledOnce();
      });

      it('sends nothing over a team someone else changed meanwhile, and offers Reload', async () => {
        server([NISHA, 'mem_other0000000000000000']);
        const { result } = change();

        await act(() => result.current.drawer.save());

        expect(api.patch).not.toHaveBeenCalled();
        expect(notifyMock.error.mock.lastCall?.[1].action.label).toBe('Reload');
      });

      it('keeps invited people who work here: the form does not list them', async () => {
        const state = server([NISHA, 'mem_invited00000000000000']);
        state.invited = ['mem_invited00000000000000'];
        const { result, onDone } = change();

        await act(() => result.current.drawer.save());

        expect(state.team).toEqual([ARJUN, 'mem_invited00000000000000']);
        expect(onDone).toHaveBeenCalledOnce();
      });

      it('a save whose answer was lost and that landed is not sent again', async () => {
        const state = server([NISHA]);
        loseNextAnswer();
        const { result, onDone } = change();

        await act(() => result.current.drawer.save());
        expect(result.current.drawer.saveState).toBe('unsure');
        await act(() => result.current.drawer.save());

        expect(state.team).toEqual([ARJUN]);
        expect(api.patch).toHaveBeenCalledOnce();
        expect(onDone).toHaveBeenCalledWith({ kind: 'saved', name: 'Vesu' });
      });

      it('a retry after a lost answer never saves over a colleague’s change', async () => {
        const state = server([NISHA]);
        loseNextAnswer();
        const { result } = change();

        await act(() => result.current.drawer.save());
        state.branch = { ...state.branch, phone: '+919000000009' };
        await act(() => result.current.drawer.save());

        expect(api.patch).toHaveBeenCalledOnce();
        expect(notifyMock.error.mock.lastCall?.[1].action.label).toBe('Reload');
      });

      it('a team put back after a lost answer is written back, never taken for unchanged', async () => {
        const state = server([NISHA, ARJUN]);
        loseNextAnswer();
        const { result, onDone } = change([NISHA, ARJUN], [NISHA]);

        await act(() => result.current.drawer.save());
        expect(state.team).toEqual([NISHA]);
        act(() => result.current.form.setValue('teamIds', [NISHA, ARJUN]));
        await act(() => result.current.drawer.save());

        expect(state.team).toEqual([NISHA, ARJUN]);
        expect(onDone).toHaveBeenCalledOnce();
      });

      it('offline it says "Not saved" at once: nothing was sent (bug 70)', async () => {
        server([NISHA]);
        onlineManager.setOnline(false);
        try {
          vi.mocked(fetchAllMembers).mockRejectedValue(
            new HttpError('Failed to fetch', 0, '/app/team', 'GET'),
          );
          const { result } = change();
          await act(() => result.current.drawer.save());
          expect(result.current.drawer.saveState).toBe('failed');
          expect(api.patch).not.toHaveBeenCalled();
        } finally {
          onlineManager.setOnline(true);
        }
      });

      it('a save the server failed changed nothing: "Not saved", and the retry sends it all', async () => {
        const state = server([NISHA]);
        vi.mocked(api.patch).mockRejectedValueOnce(
          refusal(500, { type: 'service_error' }),
        );
        const { result, onDone } = change();

        await act(() => result.current.drawer.save());
        expect(result.current.drawer.saveState).toBe('failed');
        expect(state.team).toEqual([NISHA]);
        await act(() => result.current.drawer.save());

        expect(state.team).toEqual([ARJUN]);
        expect(onDone).toHaveBeenCalledOnce();
      });
    });
  });

  describe('the server’s answers', () => {
    it('outlines Name for a name another branch has — clinozy-be gives no reason for it', async () => {
      vi.mocked(api.post).mockRejectedValue(
        refusal(409, { type: 'conflict', detail: 'Branch name already exists' }),
      );
      const { result, onStep, onDone } = render({ values: newVesu() });

      await act(() => result.current.drawer.save());

      expect(result.current.form.getFieldState('name').error?.message).toBe(
        'A branch called Vesu already exists',
      );
      expect(onStep).toHaveBeenCalledWith('place');
      expect(notifyMock.warning).toHaveBeenCalledWith(
        'A branch called Vesu already exists',
      );
      expect(onDone).not.toHaveBeenCalled();
    });

    it('says another conflict in the server’s words, blaming no field', async () => {
      vi.mocked(api.post).mockRejectedValue(
        refusal(409, {
          reason: 'branch_limit_reached',
          detail: 'Your plan allows 3 branches',
        }),
      );
      const { result, onStep } = render({ values: newVesu() });

      await act(() => result.current.drawer.save());

      expect(result.current.form.getFieldState('name').error).toBeUndefined();
      expect(onStep).not.toHaveBeenCalled();
      expect(notifyMock.warning).toHaveBeenCalledOnce();
    });

    it('a stale save offers Reload: the form shows what was saved, and the next save goes against it', async () => {
      const branch = appBranch();
      vi.mocked(api.patch)
        .mockRejectedValueOnce(
          refusal(409, { reason: 'record_changed', detail: 'Changed by usr_x' }),
        )
        .mockResolvedValueOnce({ data: branchWireRow() });
      vi.mocked(api.get).mockImplementation((path: string) =>
        Promise.resolve({
          data:
            path === '/app/branches'
              ? [branchWireRow({ area: 'Althan', updated_at: LATER })]
              : [],
        } as never),
      );
      const { result } = render({ branch, values: branchFormOf(branch, []) });

      await act(() => result.current.drawer.save());

      const [message, options] = notifyMock.error.mock.lastCall as [
        string,
        { id: string; action: { label: string; onClick: () => void } },
      ];
      expect(message).toBe(
        'Someone else saved this meanwhile. Reload to see their changes, then make yours again.',
      );
      expect(options.id).toBe('branch-save-failed');
      expect(options.action.label).toBe('Reload');
      // Until then nothing moves under the person's text.
      expect(result.current.form.getValues('area')).toBe('Vesu');

      act(() => options.action.onClick());
      await vi.waitFor(() =>
        expect(result.current.form.getValues('area')).toBe('Althan'),
      );
      await act(() => result.current.drawer.save());
      expect(vi.mocked(api.patch).mock.lastCall?.[1]).toMatchObject({
        body: { area: 'Althan', expected_updated_at: LATER },
      });
    });

    it('opens the step of a field the server refused — the hours on Contact', async () => {
      vi.mocked(api.post).mockRejectedValue(
        validation('body.closes_at', 'Closes before it opens'),
      );
      const { result, onStep } = render({ values: newVesu() });

      await act(() => result.current.drawer.save());

      expect(result.current.form.getFieldState('closesAt').error?.message).toBe(
        'Closes before it opens',
      );
      expect(onStep).toHaveBeenCalledWith('contact');
      expect(notifyMock.error).toHaveBeenCalledWith('Closes before it opens');
    });

    it('puts a refused PIN code on PIN and opens Place', async () => {
      vi.mocked(api.post).mockRejectedValue(
        validation('body.postal_code', 'Not an Indian PIN code'),
      );
      const { result, onStep } = render({ values: newVesu() });

      await act(() => result.current.drawer.save());

      expect(result.current.form.getFieldState('pin').error?.message).toBe(
        'Not an Indian PIN code',
      );
      expect(onStep).toHaveBeenCalledWith('place');
    });

    it('puts a refused team on Team and opens People', async () => {
      vi.mocked(api.post).mockRejectedValue(
        validation('body.membership_ids', 'Arjun is suspended'),
      );
      const { result, onStep } = render({ values: newVesu({ teamIds: [ARJUN] }) });

      await act(() => result.current.drawer.save());

      expect(result.current.form.getFieldState('teamIds').error?.message).toBe(
        'Arjun is suspended',
      );
      expect(onStep).toHaveBeenCalledWith('people');
    });
  });
});
