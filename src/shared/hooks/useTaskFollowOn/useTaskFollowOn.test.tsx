import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { closeTaskAfterForm } from '@/shared/api/app/tasks-api.ts';
import { keepTaskNote, keptTaskNote } from '@/shared/app/task-follow-on.ts';
import { notify } from '@/shared/notify/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { taskRecord, TEST_TASK_ID } from '@/tests/utils/task-doubles.ts';

import { useCloseTaskAfterForm } from './useTaskFollowOn.ts';

vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));
vi.mock('@/shared/api/app/tasks-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  closeTaskAfterForm: vi.fn(),
}));

const FOLLOW_ON = { taskId: TEST_TASK_ID, outcomeId: 'bookedVisit' };

function render() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useCloseTaskAfterForm(), { wrapper });
}

beforeEach(() => {
  vi.resetAllMocks();
  signInTestMember();
});

describe('useCloseTaskAfterForm (iteration 4, bug 18)', () => {
  it('closes the task with its answer and the kept note, though the form is gone, and says it', async () => {
    const answer = Promise.withResolvers<ReturnType<typeof taskRecord>>();
    vi.mocked(closeTaskAfterForm).mockReturnValue(answer.promise);
    keepTaskNote(TEST_TASK_ID, ' Prefers mornings ');
    const { result, unmount } = render();
    act(() => result.current(FOLLOW_ON, { contactId: 'con_a' }));
    await waitFor(() => expect(closeTaskAfterForm).toHaveBeenCalledOnce());
    unmount();
    const input = vi.mocked(closeTaskAfterForm).mock.calls[0]?.[0];
    expect(input).toMatchObject({
      ...FOLLOW_ON,
      contactId: 'con_a',
      note: 'Prefers mornings',
      idempotencyKey: expect.any(String),
    });
    expect(input?.wordsOf('reply', 'bookedVisit')).toBe('Booked a visit');
    await act(async () =>
      answer.resolve(taskRecord({ status: 'done', resultText: 'Booked a visit' })),
    );
    await waitFor(() =>
      expect(notify.success).toHaveBeenCalledWith('Reply to Anaya · Booked a visit'),
    );
    expect(keptTaskNote(TEST_TASK_ID)).toBe('');
  });

  it('says nothing when there was nothing to close', async () => {
    vi.mocked(closeTaskAfterForm).mockResolvedValue(null);
    const { result } = render();
    await act(async () => result.current(FOLLOW_ON));
    expect(vi.mocked(closeTaskAfterForm).mock.calls[0]?.[0].contactId).toBeNull();
    expect(notify.success).not.toHaveBeenCalled();
    expect(notify.warning).not.toHaveBeenCalled();
  });

  it('says the task is still open when the close fails, and keeps the note', async () => {
    vi.mocked(closeTaskAfterForm).mockRejectedValue(new Error('down'));
    keepTaskNote(TEST_TASK_ID, 'Prefers mornings');
    const { result } = render();
    act(() => result.current(FOLLOW_ON));
    await waitFor(() =>
      expect(notify.warning).toHaveBeenCalledWith(
        'Saved, but the task is still open. Close it in Tasks.',
      ),
    );
    expect(keptTaskNote(TEST_TASK_ID)).toBe('Prefers mornings');
  });

  it('does nothing for a form opened on its own', () => {
    const { result } = render();
    act(() => result.current(null, { contactId: 'con_a' }));
    expect(closeTaskAfterForm).not.toHaveBeenCalled();
  });
});
