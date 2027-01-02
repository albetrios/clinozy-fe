import { act, renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { errorMock } = vi.hoisted(() => ({ errorMock: vi.fn() }));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: {
    success: vi.fn(),
    error: errorMock,
    warning: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));

import { HttpError } from '@/shared/errors/HttpError.ts';
import { isFormLeft } from '@/shared/hooks/useIsStillAt/index.ts';

import { useDrawerSave } from './useDrawerSave.ts';

interface Values {
  firstName: string;
  notes: string;
}

const refusal = (status: number, error: Record<string, unknown>) =>
  new HttpError(`HTTP ${status}`, status, '/api/v1/app/leads/lead_x', 'PATCH', { error });

function renderSave(options: {
  write: () => Promise<string>;
  onStale?: () => void;
  onConflict?: (error: HttpError) => void;
  check?: () => { fields: []; message: string } | null;
  ask?: (values: Values, go: () => void) => boolean;
  holdBack?: () => boolean | Promise<boolean>;
}) {
  const onField = vi.fn();
  const onDone = vi.fn();
  const view = renderHook(() => {
    const form = useForm<Values>({ defaultValues: { firstName: '', notes: '' } });
    return {
      form,
      drawer: useDrawerSave<Values, string>({
        form,
        fieldOrder: ['firstName', 'notes'],
        onField,
        onDone,
        toastId: 'lead-save',
        ...options,
      }),
    };
  });
  return { ...view, onField, onDone };
}

describe('useDrawerSave', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('tells what a landed save closes whether its form is still there (bug 62)', async () => {
    const left: boolean[] = [];
    const open = renderSave({ write: async () => 'saved' });
    open.onDone.mockImplementation(() => left.push(isFormLeft()));
    await act(() => open.result.current.drawer.save());

    let answer: () => void = () => undefined;
    const gone = renderSave({
      write: () =>
        new Promise((resolve) => {
          answer = () => resolve('saved');
        }),
    });
    gone.onDone.mockImplementation(() => left.push(isFormLeft()));
    const saving = gone.result.current.drawer.save();
    gone.unmount();
    answer();
    await saving;
    expect(left).toEqual([false, true]);
    // Said for that one call alone.
    expect(isFormLeft()).toBe(false);
  });

  it('a stale save toasts our own words — never the server’s user id and time — with Reload, which loads the record again', async () => {
    const onStale = vi.fn();
    const onConflict = vi.fn();
    const { result } = renderSave({
      write: () =>
        Promise.reject(
          refusal(409, {
            type: 'request_error',
            code: 'conflict',
            reason: 'record_changed',
            detail:
              'This record was changed by usr_kb5tlncpzg38oat3s7nv7 at 2026-10-10T11:45:34.719Z — reload and try again',
          }),
        ),
      onStale,
      onConflict,
    });

    await act(() => result.current.drawer.save());

    expect(result.current.drawer.saveState).toBe('idle');
    expect(onConflict).not.toHaveBeenCalled();
    const [message, options] = errorMock.mock.calls[0] as [
      string,
      { id: string; action: { label: string; onClick: () => void } },
    ];
    expect(message).toBe(
      'Someone else saved this meanwhile. Reload to see their changes, then make yours again.',
    );
    expect(message).not.toMatch(/usr_|\d{4}-\d{2}-\d{2}T/);
    expect(options.id).toBe('lead-save');
    expect(options.action.label).toBe('Reload');
    options.action.onClick();
    expect(onStale).toHaveBeenCalledOnce();
  });

  it('a stale save without onStale toasts with no action', async () => {
    const { result } = renderSave({
      write: () =>
        Promise.reject(
          refusal(409, { reason: 'record_changed', detail: 'Changed meanwhile' }),
        ),
    });

    await act(() => result.current.drawer.save());

    expect(errorMock).toHaveBeenCalledWith(
      'Someone else saved this meanwhile. Reload to see their changes, then make yours again.',
      { id: 'lead-save' },
    );
  });

  it("another 409 still goes to the screen's onConflict", async () => {
    const onConflict = vi.fn();
    const conflict = refusal(409, {
      reason: 'contact_phone_exists',
      detail: 'Number taken',
    });
    const { result } = renderSave({ write: () => Promise.reject(conflict), onConflict });

    await act(() => result.current.drawer.save());

    expect(onConflict).toHaveBeenCalledWith(conflict);
    expect(errorMock).not.toHaveBeenCalled();
  });

  it('a save whose first send is still running offers Retry, never a conflict', async () => {
    const onConflict = vi.fn();
    const { result } = renderSave({
      write: () => Promise.reject(refusal(409, { code: 'conflict_in_flight' })),
      onConflict,
    });

    await act(() => result.current.drawer.save());

    expect(onConflict).not.toHaveBeenCalled();
    expect(result.current.drawer.saveState).toBe('unsure');
  });

  it("a 400 puts the server's messages on the form's fields and opens the first", async () => {
    const { result, onField } = renderSave({
      write: () =>
        Promise.reject(
          refusal(400, {
            type: 'validation_error',
            detail: 'Check the fields',
            errors: [
              { field: 'notes', message: 'Too long' },
              { field: 'first_name', message: 'Required' },
            ],
          }),
        ),
    });

    await act(() => result.current.drawer.save());

    expect(result.current.form.getFieldState('firstName').error?.message).toBe(
      'Required',
    );
    expect(result.current.form.getFieldState('notes').error?.message).toBe('Too long');
    expect(onField).toHaveBeenCalledWith('firstName');
    expect(errorMock).toHaveBeenCalledWith('Required');
  });

  it('a question holds the save until it is answered — after the checks, and on a Retry too', async () => {
    const write = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue('saved');
    const check = vi.fn<() => { fields: []; message: string } | null>();
    check
      .mockReturnValueOnce({ fields: [], message: 'Add a name' })
      .mockReturnValue(null);
    const answers: (() => void)[] = [];
    const ask = vi.fn((_values: Values, go: () => void) => {
      answers.push(go);
      return true;
    });
    const { result, onDone } = renderSave({ write, check, ask });

    await act(() => result.current.drawer.save());
    expect(ask).not.toHaveBeenCalled();

    await act(() => result.current.drawer.save());
    expect(ask).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
    expect(result.current.drawer.saveState).toBe('idle');

    await act(async () => answers[0]?.());
    expect(write).toHaveBeenCalledTimes(1);
    const [, options] = errorMock.mock.calls.at(-1) as [
      string,
      { action: { onClick: () => void } },
    ];
    await act(async () => options.action.onClick());
    expect(ask).toHaveBeenCalledTimes(2);
    await act(async () => answers[1]?.());
    expect(onDone).toHaveBeenCalledWith('saved', false);
  });

  // Bug 193 review: a save waiting on a promised `holdBack` is a save — "Saving…", every exit
  // held — and a drawer gone meanwhile sends nothing.
  describe('a save held on a promised holdBack', () => {
    const deferred = () => {
      let answer: (held: boolean) => void = () => undefined;
      const promise = new Promise<boolean>((resolve) => {
        answer = resolve;
      });
      return { promise, answer };
    };

    it('is holding while it waits, then saves once — a second press is the same save', async () => {
      const wait = deferred();
      const holdBack = vi.fn(() => wait.promise);
      const write = vi.fn(async () => 'saved');
      const { result, onDone } = renderSave({ write, holdBack });

      let saved: Promise<void> | undefined;
      act(() => {
        saved = result.current.drawer.save();
      });
      expect(result.current.drawer.isHolding).toBe(true);
      expect(result.current.drawer.saveState).toBe('idle');
      act(() => {
        void result.current.drawer.save();
      });
      expect(holdBack).toHaveBeenCalledTimes(1);

      await act(async () => {
        wait.answer(false);
        await saved;
      });
      expect(write).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith('saved', false);
      expect(result.current.drawer.isHolding).toBe(false);
    });

    it('goes back to idle when the wait holds the save', async () => {
      const write = vi.fn(async () => 'saved');
      const { result } = renderSave({ write, holdBack: async () => true });
      await act(() => result.current.drawer.save());
      expect(result.current.drawer.isHolding).toBe(false);
      expect(result.current.drawer.saveState).toBe('idle');
      expect(write).not.toHaveBeenCalled();
    });

    it('sends nothing when the drawer goes while it waits', async () => {
      const wait = deferred();
      const write = vi.fn(async () => 'saved');
      const { result, unmount, onDone } = renderSave({
        write,
        holdBack: () => wait.promise,
      });
      let saved: Promise<void> | undefined;
      act(() => {
        saved = result.current.drawer.save();
      });
      unmount();
      wait.answer(false);
      await saved;
      expect(write).not.toHaveBeenCalled();
      expect(onDone).not.toHaveBeenCalled();
    });
  });
});
