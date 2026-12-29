import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { translateFormMessage } from '@/lib/i18n/translate-form-message.ts';
import { authApi } from '@/shared/api/auth-api.ts';
import { type MfaVerifyInput, mfaVerifySchema } from '@/shared/api/auth-contracts.ts';
import { skipAutoGoogleSignIn } from '@/shared/auth/auto-google-sign-in.ts';
import { CaptchaSlot } from '@/shared/auth/captcha/CaptchaSlot.tsx';
import { useCaptchaIntent } from '@/shared/auth/captcha/useCaptchaIntent/index.ts';
import {
  clearMfaHandoff,
  readMfaHandoff,
  stashSignInNotice,
} from '@/shared/auth/mfa-handoff.ts';
import { safeRedirect } from '@/shared/auth/redirect-safety.ts';
import { establishSession } from '@/shared/auth/service.ts';
// The field by its own module and the plain Input, not DrawerInput: that one brings the microphone.
import { DRAWER_INPUT_CLASS } from '@/shared/components/DrawerField/drawer-field-controls.ts';
import { DrawerField } from '@/shared/components/DrawerField/DrawerField.tsx';
import { PublicCardHeader } from '@/shared/components/PublicFrame/index.ts';
import { TotpCodeInput } from '@/shared/components/TotpCodeInput/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { Input } from '@/shared/components/ui/input.tsx';
import { FormError } from '@/shared/forms/FormError/index.ts';
import { useCodeShake } from '@/shared/hooks/useCodeShake/index.ts';
import { useFocusWhenReady } from '@/shared/hooks/useFocusWhenReady/index.ts';
import { useHoldUnfinishedWork } from '@/shared/hooks/useHoldUnfinishedWork/index.ts';

import {
  AUTH_KEYS,
  AUTH_MFA_RECOVERY_MAX_LENGTH,
  AUTH_NS,
  MFA_TEST_IDS,
} from '../../mfa.constants.ts';
import { endsTheSignIn, mfaErrorMessage } from './mfa-error-message.ts';

type LocationState = { mfaToken?: string; redirect?: string };

/** This screen's one captcha-gated control, for {@link useCaptchaIntent}. */
const MFA_CHALLENGE_KEY = 'mfa';

/** The first factor's hand-off: router state first, else this tab's stash. */
function pendingSecondFactor(state: LocationState | undefined) {
  const handoff = readMfaHandoff();
  return {
    mfaToken: state?.mfaToken ?? handoff.mfaSessionToken,
    redirectTarget: state?.redirect ?? handoff.redirect,
  };
}

export function MfaForm() {
  const { t } = useTranslation(AUTH_NS);
  const [apiError, setApiError] = useState<string | null>(null);
  const { codeShake, startCodeShake } = useCodeShake();
  const { challengeFor, ensureToken } = useCaptchaIntent();
  /**
   * Synchronous single-flight latch (house rule 1). `isSubmitting` only flips on
   * the next render, so a double-click — or a second `onComplete` from the code
   * boxes — slips through in the frame before it lands. The MFA session token is
   * SINGLE USE: the second request spends a token clinozy-be has already burned, so
   * a duplicate does not just waste a round trip, it fails the login outright.
   */
  const verifyingRef = useRef(false);
  /**
   * Stays true from a successful verify until this component unmounts. Awaiting
   * `navigate()` is not enough on its own — React can paint between the verify
   * resolving and the route swapping, which is what flipped "Verifying..." back
   * to an armed "Verify" and invited the duplicate submit.
   */
  const [handedOff, setHandedOff] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { mfaToken, redirectTarget } = pendingSecondFactor(
    location.state as LocationState | undefined,
  );

  const {
    control,
    register,
    handleSubmit,
    setValue,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<MfaVerifyInput>({
    resolver: zodResolver(mfaVerifySchema),
    defaultValues: { code: '', useRecoveryCode: false },
  });
  // `useWatch`, not `watch()`: the React Compiler cannot memoize around the value
  // `watch()` returns, so it skipped this whole component.
  const useRecovery = useWatch({ control, name: 'useRecoveryCode' }) ?? false;
  /** Verify in flight, or verified and on its way out. Nothing here stays live. */
  const pending = isSubmitting || handedOff;
  useHoldUnfinishedWork(isDirty || pending);
  const formRef = useRef<HTMLFormElement>(null);
  // On arrival, after switching between the two kinds of code, and after a refusal: the field
  // is disabled while it verifies, which drops focus to the page.
  useFocusWhenReady(formRef, {
    pending,
    turn: `${useRecovery ? 'recovery' : 'code'}:${apiError ?? ''}`,
  });

  const onSubmit = async (data: MfaVerifyInput) => {
    // The latch, not `disabled`, is what guarantees one gesture spends one token.
    if (verifyingRef.current) return;
    verifyingRef.current = true;

    setApiError(null);
    if (!mfaToken) {
      verifyingRef.current = false;
      setApiError(t(AUTH_KEYS.mfa.errors.sessionExpired));
      return;
    }
    if (!(await ensureToken(MFA_CHALLENGE_KEY, setApiError))) {
      verifyingRef.current = false;
      return;
    }
    try {
      const { accessToken } = await authApi.mfaVerify(data, mfaToken);
      // Verified. The token is spent and the route is about to change: hold the
      // pending state (latch NOT released) so the form cannot be re-armed.
      setHandedOff(true);
      clearMfaHandoff();
      await establishSession(accessToken);
      await navigate({ to: safeRedirect(redirectTarget) ?? '/', replace: true });
    } catch (err) {
      if (endsTheSignIn(err)) {
        // The ticket is spent: no code can pass here any more, so the sign-in starts over, saying
        // why, with the page first asked for kept. The latch stays held — this screen is done.
        setHandedOff(true);
        clearMfaHandoff();
        stashSignInNotice(mfaErrorMessage(err));
        skipAutoGoogleSignIn();
        const redirect = safeRedirect(redirectTarget);
        await navigate({
          to: '/login',
          search: redirect && redirect !== '/' ? { redirect } : {},
          replace: true,
        }).catch(() => {
          // Never strand the person on "Verifying…": the way back is on the screen itself.
          verifyingRef.current = false;
          setHandedOff(false);
          setApiError(mfaErrorMessage(err));
        });
        return;
      }
      // Only a failure re-arms the form — the user needs a fresh code either way.
      verifyingRef.current = false;
      setHandedOff(false);
      setValue('code', '');
      if (!useRecovery) startCodeShake();
      setApiError(mfaErrorMessage(err));
    }
  };

  // Not once the ticket has done its work: this screen is on its way out, not expired.
  if (!mfaToken && !handedOff) {
    return (
      <div className="flex flex-col gap-5" data-testid={MFA_TEST_IDS.form}>
        <PublicCardHeader
          size="display"
          title={t(AUTH_KEYS.mfa.sessionExpiredHeading)}
          description={t(AUTH_KEYS.mfa.sessionExpiredSubheading)}
        />
        <Button asChild className="w-full">
          <Link to="/login">{t(AUTH_KEYS.common.signIn)}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5" data-testid={MFA_TEST_IDS.form}>
      <PublicCardHeader
        size="display"
        title={t(AUTH_KEYS.mfa.heading)}
        description={
          useRecovery ? t(AUTH_KEYS.mfa.recoveryHint) : t(AUTH_KEYS.mfa.authenticatorHint)
        }
      />

      <form
        ref={formRef}
        // Bound at submit time, not during render: `onSubmit` reads refs, and
        // handing a ref-reading callback to `handleSubmit()` during render is what
        // react-hooks/refs forbids. (Hidden while `watch()` made the compiler skip
        // this component.)
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      >
        <div className="flex flex-col gap-4">
          <FormError message={apiError} data-testid={MFA_TEST_IDS.formError} />

          <DrawerField
            label={
              useRecovery
                ? t(AUTH_KEYS.mfa.recoveryCodeLabel)
                : t(AUTH_KEYS.mfa.codeLabel)
            }
            htmlFor="mfa-code"
            error={translateFormMessage(errors.code?.message)}
          >
            {useRecovery ? (
              <Input
                id="mfa-code"
                type="text"
                className={DRAWER_INPUT_CLASS}
                spellCheck={false}
                inputMode="text"
                autoComplete="one-time-code"
                placeholder={t(AUTH_KEYS.mfa.recoveryPlaceholder)}
                maxLength={AUTH_MFA_RECOVERY_MAX_LENGTH}
                disabled={pending}
                aria-invalid={!!errors.code}
                aria-describedby={errors.code ? 'mfa-code-error' : undefined}
                data-testid={MFA_TEST_IDS.code}
                {...register('code')}
              />
            ) : (
              <Controller
                name="code"
                control={control}
                render={({ field }) => (
                  <TotpCodeInput
                    id="mfa-code"
                    value={field.value}
                    onChange={field.onChange}
                    onComplete={() => {
                      // Belt to `disabled`'s braces: a paste that lands in the
                      // same frame as the first submit never reaches the API.
                      if (verifyingRef.current) return;
                      handleSubmit(onSubmit)().catch(() => {
                        /* onSubmit maps its own errors to form state */
                      });
                    }}
                    disabled={pending}
                    invalid={!!errors.code || !!apiError}
                    shake={codeShake}
                    testId={MFA_TEST_IDS.code}
                    aria-label={t(AUTH_KEYS.mfa.codeLabel)}
                    className="justify-start"
                  />
                )}
              />
            )}
          </DrawerField>

          {/* The code is captcha-gated like the sign-in's: a challenge appears above its button. */}
          <CaptchaSlot
            active={challengeFor === MFA_CHALLENGE_KEY}
            testId={MFA_TEST_IDS.captchaSlot}
            className="empty:hidden"
          />

          <div>
            {/* `isLoading`, not just `disabled`: the shared Button renders the
                spinner, sets `disabled` AND `aria-busy` from the one prop. A
                label that only changes to "Verifying..." reads as a dead button
                on a slow connection — nothing on it is moving. */}
            <Button
              type="submit"
              className="w-full"
              isLoading={pending}
              data-testid={MFA_TEST_IDS.submit}
            >
              {pending ? t(AUTH_KEYS.mfa.verifying) : t(AUTH_KEYS.mfa.submit)}
            </Button>
          </div>

          <div className="border-t pt-4">
            <Button
              type="button"
              variant="link"
              size="sm"
              className="text-detail text-foreground h-auto p-0 font-medium underline underline-offset-4"
              disabled={pending}
              onClick={() => {
                setValue('useRecoveryCode', !useRecovery);
                setValue('code', '', { shouldValidate: false });
                setApiError(null);
              }}
              data-testid={MFA_TEST_IDS.toggleRecovery}
            >
              {useRecovery
                ? t(AUTH_KEYS.mfa.useAuthenticator)
                : t(AUTH_KEYS.mfa.useRecovery)}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
