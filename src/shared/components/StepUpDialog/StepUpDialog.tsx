import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { authApi } from '@/shared/api/auth-api.ts';
import {
  listAuthMethods,
  stepUpWithEmailCode,
  stepUpWithPassword,
  stepUpWithTotp,
} from '@/shared/api/step-up-api.ts';
import { DrawerField, DrawerInput } from '@/shared/components/DrawerField/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { settingsHash } from '@/shared/components/SettingsModal/settings-hash-grammar.ts';
import { SkeletonBar } from '@/shared/components/SkeletonRows/index.ts';
import { TotpCodeInput } from '@/shared/components/TotpCodeInput/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { getRateLimitRetryAfterSeconds } from '@/shared/errors/rate-limit.ts';
import { FormError } from '@/shared/forms/FormError/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useMfaStatus } from '@/shared/hooks/useMfa/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';

/** What the dialog can check: the account's password, its 2FA code or an emailed code. */
export type StepUpFactor = 'password' | 'totp' | 'email';

/** One factor to enter: the light 560px drawer (`_patterns.md:28`). */
const STEP_UP_PROFILE = { fieldCount: 1 } as const;

export interface StepUpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the step-up window opens, with what was checked — re-run the action here. */
  onVerified: (factor: StepUpFactor) => void;
  /**
   * Whether the bootstrap email-code factor may be offered. Destructive
   * mutations (revoke/delete) need a STRONG window clinozy-be only grants for
   * password/TOTP — pass `false` there so the dialog never offers a factor the
   * backend would reject.
   */
  allowEmailCode?: boolean;
}

/**
 * Which factor to ask for: MFA accounts must verify TOTP (clinozy-be rejects
 * their password/email step-up); password accounts re-enter their password;
 * passwordless-no-MFA accounts use the bootstrap email code where allowed. Where it
 * is not, they have nothing to give (`null`): the dialog sends them to set up 2FA.
 */
function resolveFactor(
  mfaEnabled: boolean,
  hasPassword: boolean,
  allowEmailCode: boolean,
): StepUpFactor | null {
  if (mfaEnabled) return 'totp';
  if (hasPassword) return 'password';
  return allowEmailCode ? 'email' : null;
}

/** The input block for the active factor (password / TOTP / email code). */
function StepUpFactorFields({
  factor,
  password,
  onPasswordChange,
  code,
  onCodeChange,
  email,
  codeSent,
  isSending,
  onResend,
}: {
  factor: StepUpFactor | null;
  password: string;
  onPasswordChange: (value: string) => void;
  code: string;
  onCodeChange: (value: string) => void;
  email: string;
  codeSent: boolean;
  /** A send is in flight — the link must not fire a second email. */
  isSending: boolean;
  onResend: () => void;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const keys = SETTINGS_KEYS.security.stepUp;

  if (factor === null) {
    return (
      <p
        className="text-muted-foreground text-body text-pretty"
        data-testid="step-up-set-up-first"
      >
        {t(keys.setUpFirst)}
      </p>
    );
  }

  if (factor === 'password') {
    return (
      <DrawerField label={t(keys.passwordLabel)} htmlFor="step-up-password">
        <DrawerInput
          id="step-up-password"
          type="password"
          capitalize={false}
          autoComplete="current-password"
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          data-testid="step-up-password"
        />
      </DrawerField>
    );
  }

  if (factor === 'totp') {
    return (
      <DrawerField label={t(keys.totpLabel)} htmlFor="step-up-code">
        <TotpCodeInput
          id="step-up-code"
          value={code}
          onChange={onCodeChange}
          testId="step-up-code"
        />
      </DrawerField>
    );
  }

  return (
    <DrawerField label={t(keys.emailCodeLabel)} htmlFor="step-up-code">
      <TotpCodeInput
        id="step-up-code"
        value={code}
        onChange={onCodeChange}
        charset="alphanumeric"
        testId="step-up-code"
      />
      {codeSent ? (
        // Only once a send has actually SUCCEEDED: this line used to appear
        // beside "we couldn't send the code", which cannot both be true.
        <p className="text-muted-foreground text-xs" data-testid="step-up-sent-to">
          {t(keys.emailCodeSent, { email: isolateText(email, 'ltr') })}
        </p>
      ) : null}
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto self-start p-0"
        isLoading={isSending}
        onClick={onResend}
        data-testid="step-up-resend"
      >
        {codeSent ? t(keys.resent) : t(keys.resend)}
      </Button>
    </DrawerField>
  );
}

/**
 * Re-authentication drawer for clinozy-be's "recent step-up" gate on sensitive
 * credential mutations (MFA enrollment, passkey registration, revokes). Picks
 * the right factor for the account, verifies it, then hands control back via
 * `onVerified` so the caller retries the original action. Every caller sits in
 * Settings, so it opens as a child drawer stacked on whatever asked (Back
 * returns there), and it holds every exit while the factor is being verified.
 * An account with no factor the action accepts gets the way to one instead of a
 * field it cannot fill: Settings › Security, where two-factor is set up.
 */
export function StepUpDialog({
  open,
  onOpenChange,
  onVerified,
  allowEmailCode = true,
}: StepUpDialogProps) {
  const { t } = useTranslation(SETTINGS_NS);
  const keys = SETTINGS_KEYS.security.stepUp;
  const navigate = useNavigate();
  const email = useAuthStore((s) => s.user?.email) ?? '';
  // The WHOLE query: `?? false` reads as "this account has no second factor",
  // which sends an MFA user down the email-code branch — an unnecessary
  // verification email — before the real answer arrives and the field swaps to
  // the TOTP input under their cursor (SET-9).
  const mfaStatus = useMfaStatus();
  const mfaEnabled = mfaStatus.data ?? false;
  const methods = useAppQuery({
    queryKey: ['auth', 'auth-methods'],
    queryFn: listAuthMethods,
    enabled: open,
    staleTime: 60_000,
  });

  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [isSending, setIsSending] = useState(false);
  /** Seconds until the server takes a new send after a refusal that named its wait. */
  const [waitSeconds, setWaitSeconds] = useState<number | null>(null);
  const sentForOpen = useRef(false);
  /**
   * Synchronous twins of `submitting` / `isSending`. Both buttons are disabled
   * from state, which only lands a render later — a double-press (or Enter held
   * for a beat) fires the handler twice before that. One is a second step-up
   * attempt against a rate-limited endpoint; the other is a second email
   * (SET-9). See agent-os/rules/fe-resilient-interactions.mdc section 1.
   */
  const submittingRef = useRef(false);
  const sendingRef = useRef(false);
  /** The form the footer's Verify submits — Enter in the field verifies too. */
  const formId = `step-up-form-${useId().replace(/:/g, '')}`;

  const hasPassword = (methods.data ?? []).some((m) => m.methodType === 'PASSWORD');
  /** Both reads answered — until then the factor is a guess, not a decision. */
  const factorResolved = !(mfaStatus.isPending || methods.isPending);
  const factor = resolveFactor(mfaEnabled, hasPassword, allowEmailCode);
  const noFactor = factorResolved && factor === null;

  const sendEmailCode = useCallback(() => {
    if (!email || sendingRef.current) return;
    sendingRef.current = true;
    setIsSending(true);
    setWaitSeconds(null);
    authApi
      .emailVerificationCodeSend(email)
      .then(() => {
        setError(null);
        setCodeSent(true);
      })
      .catch((cause: unknown) => {
        // A send that fails is not a code that did not match: say what happened. A refusal
        // that names its wait says it too, and the effect below sends once it is over.
        const wait = getRateLimitRetryAfterSeconds(cause);
        if (wait === undefined) {
          setError(t(keys.sendFailed));
          return;
        }
        setError(t(keys.sendWait, { count: wait }));
        setWaitSeconds(wait);
      })
      .finally(() => {
        sendingRef.current = false;
        setIsSending(false);
      });
  }, [email, keys.sendFailed, keys.sendWait, t]);

  // Closing (or a send by hand) cancels the wait.
  useEffect(() => {
    if (!open || waitSeconds === null) return;
    const timer = setTimeout(sendEmailCode, waitSeconds * 1000);
    return () => clearTimeout(timer);
  }, [open, waitSeconds, sendEmailCode]);

  // Auto-send the email code once per open of the email factor. State setters
  // only run inside the request's async continuation, never synchronously.
  useEffect(() => {
    if (!open) {
      sentForOpen.current = false;
      return;
    }
    // Gated on BOTH reads: sending on a half-known account is the email the
    // user should never have received.
    if (factor === 'email' && !sentForOpen.current && factorResolved) {
      sentForOpen.current = true;
      sendEmailCode();
    }
  }, [open, factor, factorResolved, sendEmailCode]);

  function handleOpenChange(next: boolean) {
    if (!next) {
      setPassword('');
      setCode('');
      setError(null);
      setCodeSent(false);
      setWaitSeconds(null);
    }
    onOpenChange(next);
  }

  /** No factor to check: over to where one is set up, the page under Settings unchanged. */
  function openSecuritySettings() {
    handleOpenChange(false);
    void navigate({
      to: '.',
      hash: settingsHash('account', 'security'),
      search: (previous) => previous,
      replace: true,
    });
  }

  async function submit() {
    if (noFactor) {
      openSecuritySettings();
      return;
    }
    if (submittingRef.current || factor === null) return;
    submittingRef.current = true;
    setError(null);
    setSubmitting(true);
    try {
      if (factor === 'password') await stepUpWithPassword(password);
      else if (factor === 'totp') await stepUpWithTotp(code);
      else await stepUpWithEmailCode(code);
      handleOpenChange(false);
      onVerified(factor);
    } catch {
      setError(t(keys.invalid));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const entryIncomplete = factor === 'password' ? password.length === 0 : code.length < 6;
  const submitDisabled = submitting || !factorResolved || (!noFactor && entryIncomplete);

  return (
    <RecordDrawer
      open={open}
      onClose={() => handleOpenChange(false)}
      title={t(keys.title)}
      sub={t(keys.description)}
      content={STEP_UP_PROFILE}
      stacked
      saveLabel={t(noFactor ? SETTINGS_KEYS.security.mfa.setup : keys.verify)}
      savingLabel={t(keys.verifying)}
      saveFormId={formId}
      saveState={submitting ? 'saving' : 'idle'}
      saveDisabled={submitDisabled}
      saveTestId={noFactor ? 'step-up-set-up' : 'step-up-submit'}
      testId="step-up-dialog"
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {factorResolved ? (
          <StepUpFactorFields
            factor={factor}
            password={password}
            onPasswordChange={setPassword}
            code={code}
            onCodeChange={setCode}
            email={email}
            codeSent={codeSent}
            isSending={isSending}
            onResend={sendEmailCode}
          />
        ) : (
          // The factor's field while the account's factors are read: its
          // label and its input as the design's flat bars (`_patterns.md:282`).
          <div className="flex flex-col gap-1.5" data-testid="step-up-loading">
            <SkeletonBar className="w-40" />
            <SkeletonBar shape="field" />
          </div>
        )}

        {/*
          The house error surface (icon + tinted card, `role="alert"`), the
          same one the sign-in form uses — a bare red sentence read as a hint
          under the field rather than as the thing that went wrong (SET-25).
        */}
        <FormError message={error} data-testid="step-up-error" />
      </form>
    </RecordDrawer>
  );
}
