import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  isStepUpRequiredError,
  SECOND_FACTOR_NOT_SETTLED_REASON,
  STRONG_STEP_UP_REQUIRED_REASON,
} from '@/shared/api/step-up-api.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { apiErrorReason } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';

import { StepUpDialog, type StepUpFactor } from './StepUpDialog.tsx';

interface GuardOptions {
  /** Offer the bootstrap email-code factor (false for destructive mutations). */
  allowEmailCode?: boolean;
  /** Non-step-up errors land here (step-up 403s never do — they open the dialog). */
  onError?: (error: unknown) => void;
}

interface PendingStepUp {
  action: () => Promise<unknown>;
  options?: GuardOptions;
  /** Whether the emailed code is good enough for what was refused. */
  allowEmailCode: boolean;
}

/**
 * What a step-up 403 leads to: the dialog (`ask`), or a line that says why the check just made —
 * or any check this account can make — does not pass, so the same box never comes back.
 *
 * `verifiedWith` is the factor the dialog checked right before this run, `null` on a first run.
 * The one ask that follows a check is the emailed code refused by the STRONG gate: the dialog
 * then asks for the factor that does pass, or shows how to set one up.
 */
function stepUpOutcome(
  error: unknown,
  verifiedWith: StepUpFactor | null,
): 'ask' | 'notSettled' | 'refusedAgain' {
  const reason = apiErrorReason(error);
  if (reason === SECOND_FACTOR_NOT_SETTLED_REASON) return 'notSettled';
  if (verifiedWith === null) return 'ask';
  return verifiedWith === 'email' && reason === STRONG_STEP_UP_REQUIRED_REASON
    ? 'ask'
    : 'refusedAgain';
}

/**
 * Guard for step-up-gated mutations. Wrap the call: on clinozy-be's step-up 403
 * it opens {@link StepUpDialog} and re-runs the action after verification; any
 * other error goes to `options.onError`. A re-run refused for the check just made
 * is said in a toast of its own, never the same box again. Every caller sits in
 * Settings, whose copy (`settings`) is loaded.
 *
 * **`guard` RETURNS its promise**, settling only when the action does. It used
 * to return `void`, so a caller like `ConfirmDialog` — which does
 * `await onConfirm()` to hold a busy state — resolved instantly: the dialog
 * closed on click and whatever came back (an error, the step-up prompt) landed
 * on a screen the gesture had already left (SET-8).
 *
 * ```tsx
 * const { guard, isGuarding, isSteppingUp, stepUpDialog } = useStepUpGuard();
 * await guard(() => begin.mutateAsync().then(onBegun), { onError: notifyFailed });
 * // …render {stepUpDialog} once at the component root.
 * ```
 */
export function useStepUpGuard() {
  const { t } = useTranslation(SETTINGS_NS);
  const [pending, setPending] = useState<PendingStepUp | null>(null);
  const [isGuarding, setIsGuarding] = useState(false);
  // Synchronous twin of `isGuarding` — a second click in the same frame lands
  // before React has re-rendered the button disabled, and these actions are
  // credential mutations (disable 2FA, revoke a passkey). One gesture, one run.
  const guardingRef = useRef(false);

  const run = useCallback(
    async (
      action: () => Promise<unknown>,
      options: GuardOptions | undefined,
      verifiedWith: StepUpFactor | null,
    ): Promise<void> => {
      if (guardingRef.current) return;
      guardingRef.current = true;
      setIsGuarding(true);
      try {
        await action();
      } catch (error: unknown) {
        if (!isStepUpRequiredError(error)) {
          options?.onError?.(error);
          return;
        }
        const outcome = stepUpOutcome(error, verifiedWith);
        if (outcome === 'ask') {
          // Not a failure — the dialog takes over and re-runs the action.
          setPending({
            action,
            options,
            allowEmailCode:
              apiErrorReason(error) !== STRONG_STEP_UP_REQUIRED_REASON &&
              (options?.allowEmailCode ?? true),
          });
          return;
        }
        // Mutations never toast a step-up refusal, so it is said here.
        notify.error(t(SETTINGS_KEYS.security.stepUp[outcome]), {
          id: 'step-up-refused-again',
        });
      } finally {
        guardingRef.current = false;
        setIsGuarding(false);
      }
    },
    [t],
  );

  const guard = useCallback(
    (action: () => Promise<unknown>, options?: GuardOptions): Promise<void> =>
      run(action, options, null),
    [run],
  );

  const stepUpDialog = pending ? (
    <StepUpDialog
      open
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
      allowEmailCode={pending.allowEmailCode}
      onVerified={(factor) => {
        const { action, options } = pending;
        setPending(null);
        void run(action, options, factor);
      }}
    />
  ) : null;

  return {
    guard,
    isGuarding,
    /**
     * The re-authentication DIALOG is open. Distinct from `isGuarding`, which
     * also covers the action itself: "one ceremony at a time" is a reason to
     * block a sibling control, "one row is being removed" is not (SET-24).
     */
    isSteppingUp: pending !== null,
    stepUpDialog,
  };
}
