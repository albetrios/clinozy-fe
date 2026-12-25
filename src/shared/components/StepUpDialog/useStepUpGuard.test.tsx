import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

const { notifyError, verifiedWith } = vi.hoisted(() => ({
  notifyError: vi.fn(),
  /** The factor the stubbed dialog says it checked. */
  verifiedWith: { value: 'email' },
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: { error: notifyError } }));
// The dialog has its own suite — stub it to a button that fires onVerified.
vi.mock('./StepUpDialog.tsx', () => ({
  StepUpDialog: ({
    onVerified,
    allowEmailCode,
  }: {
    onVerified: (factor: string) => void;
    allowEmailCode?: boolean;
  }) => (
    <button
      type="button"
      data-testid="stub-step-up"
      data-allow-email={String(allowEmailCode)}
      onClick={() => onVerified(verifiedWith.value)}
    >
      verify
    </button>
  ),
}));

import { useStepUpGuard } from './useStepUpGuard.tsx';

function Harness({
  action,
  allowEmailCode,
  onError,
}: {
  action: () => Promise<unknown>;
  allowEmailCode?: boolean;
  onError?: (error: unknown) => void;
}) {
  const { guard, stepUpDialog } = useStepUpGuard();
  return (
    <div>
      <button
        type="button"
        data-testid="run"
        onClick={() => guard(action, { allowEmailCode, onError })}
      >
        run
      </button>
      {stepUpDialog}
    </div>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  verifiedWith.value = 'email';
});

/** clinozy-be's step-up 403 with its machine reason. */
const stepUpRefusal = (reason: string) =>
  new HttpError('Forbidden', 403, '/x', 'DELETE', { error: { reason } });

describe('useStepUpGuard', () => {
  it('opens the dialog on a step-up 403 and re-runs the action after verification', async () => {
    const action = vi
      .fn()
      .mockRejectedValueOnce(stepUpRefusal('recent_step_up_required'))
      .mockResolvedValueOnce('ok');
    const user = userEvent.setup();
    render(<Harness action={action} allowEmailCode={false} />);

    await user.click(screen.getByTestId('run'));
    const stub = await screen.findByTestId('stub-step-up');
    expect(stub).toHaveAttribute('data-allow-email', 'false');

    await user.click(stub);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    // The retry succeeded — no dialog remains.
    expect(screen.queryByTestId('stub-step-up')).not.toBeInTheDocument();
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('offers no email code when the server names the strong check', async () => {
    const action = vi.fn().mockRejectedValue(stepUpRefusal('strong_step_up_required'));
    const user = userEvent.setup();
    render(<Harness action={action} />);

    await user.click(screen.getByTestId('run'));
    expect(await screen.findByTestId('stub-step-up')).toHaveAttribute(
      'data-allow-email',
      'false',
    );
  });

  it('asks for a stronger factor when the emailed code was not enough', async () => {
    const action = vi
      .fn()
      .mockRejectedValueOnce(stepUpRefusal('recent_step_up_required'))
      .mockRejectedValue(stepUpRefusal('strong_step_up_required'));
    const user = userEvent.setup();
    render(<Harness action={action} />);

    await user.click(screen.getByTestId('run'));
    const first = await screen.findByTestId('stub-step-up');
    expect(first).toHaveAttribute('data-allow-email', 'true');
    await user.click(first);

    await waitFor(() =>
      expect(screen.getByTestId('stub-step-up')).toHaveAttribute(
        'data-allow-email',
        'false',
      ),
    );
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('says a check refused again once, and never opens the same box again', async () => {
    // Regression: a 2FA app added days ago passes the box but not the strong gate, so the
    // box came back after every correct code, for ever.
    verifiedWith.value = 'totp';
    const action = vi.fn().mockRejectedValue(stepUpRefusal('strong_step_up_required'));
    const onError = vi.fn();
    const user = userEvent.setup();
    render(<Harness action={action} onError={onError} />);

    await user.click(screen.getByTestId('run'));
    await user.click(await screen.findByTestId('stub-step-up'));

    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    expect(notifyError).toHaveBeenCalledWith(
      expect.stringContaining('stronger confirmation'),
      { id: 'step-up-refused-again' },
    );
    expect(action).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('stub-step-up')).not.toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();
  });

  it('says why a new authenticator app cannot confirm yet, with no box at all', async () => {
    const action = vi.fn().mockRejectedValue(stepUpRefusal('second_factor_not_settled'));
    const user = userEvent.setup();
    render(<Harness action={action} />);

    await user.click(screen.getByTestId('run'));

    await waitFor(() =>
      expect(notifyError).toHaveBeenCalledWith(
        expect.stringContaining('less than 3 days ago'),
        { id: 'step-up-refused-again' },
      ),
    );
    expect(screen.queryByTestId('stub-step-up')).not.toBeInTheDocument();
  });

  it('routes non-step-up errors to onError without opening the dialog', async () => {
    const failure = new Error('boom');
    const action = vi.fn().mockRejectedValue(failure);
    const onError = vi.fn();
    const user = userEvent.setup();
    render(<Harness action={action} onError={onError} />);

    await user.click(screen.getByTestId('run'));

    await waitFor(() => expect(onError).toHaveBeenCalledWith(failure));
    expect(screen.queryByTestId('stub-step-up')).not.toBeInTheDocument();
  });

  // ── SET-8: the guard's promise is what a dialog holds its busy state on ────

  it('resolves only once the action settles', async () => {
    // Regression: `guard` returned void, so ConfirmDialog's `await onConfirm()`
    // resolved instantly — the dialog vanished the moment you clicked Disable,
    // and the step-up prompt arrived seconds later with nothing to attach it to.
    let release!: (value: unknown) => void;
    const action = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const settled = vi.fn();

    function Await() {
      const { guard } = useStepUpGuard();
      return (
        <button
          type="button"
          data-testid="run"
          onClick={() => void guard(action).then(settled)}
        >
          run
        </button>
      );
    }
    const user = userEvent.setup();
    render(<Await />);
    await user.click(screen.getByTestId('run'));

    await waitFor(() => expect(action).toHaveBeenCalled());
    expect(settled).not.toHaveBeenCalled(); // still in flight — dialog stays busy

    release(undefined);
    await waitFor(() => expect(settled).toHaveBeenCalledTimes(1));
  });

  it('reports isGuarding while the action is in flight', async () => {
    let release!: (value: unknown) => void;
    const action = () =>
      new Promise((resolve) => {
        release = resolve;
      });

    function Flagged() {
      const { guard, isGuarding } = useStepUpGuard();
      return (
        <>
          <span data-testid="flag">{String(isGuarding)}</span>
          <button type="button" data-testid="run" onClick={() => void guard(action)}>
            run
          </button>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Flagged />);
    expect(screen.getByTestId('flag')).toHaveTextContent('false');

    await user.click(screen.getByTestId('run'));
    await waitFor(() => expect(screen.getByTestId('flag')).toHaveTextContent('true'));

    release(undefined);
    await waitFor(() => expect(screen.getByTestId('flag')).toHaveTextContent('false'));
  });

  it('drops a second guarded run fired before the first settles', async () => {
    // These are credential mutations — disable 2FA, revoke a passkey. One
    // gesture, one run, even inside the frame before the button disables.
    let release!: (value: unknown) => void;
    const action = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );

    function Twice() {
      const { guard } = useStepUpGuard();
      return (
        <button
          type="button"
          data-testid="run"
          onClick={() => {
            void guard(action);
            void guard(action);
          }}
        >
          run
        </button>
      );
    }
    const user = userEvent.setup();
    render(<Twice />);
    await user.click(screen.getByTestId('run'));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    release(undefined);
  });
});
