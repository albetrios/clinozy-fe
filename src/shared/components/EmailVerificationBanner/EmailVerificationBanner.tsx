import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { authApi } from '@/shared/api/auth-api.ts';
import { CaptchaSlot } from '@/shared/auth/captcha/CaptchaSlot.tsx';
import { useCaptchaIntent } from '@/shared/auth/captcha/useCaptchaIntent/index.ts';
import { useTurnstileReady } from '@/shared/auth/captcha/useTurnstileReady/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { mapFrontendError } from '@/shared/errors/map-frontend-error.ts';
import { useMeContext } from '@/shared/hooks/useMeContext/index.ts';
import { Mail } from '@/shared/icons/index.ts';
import { LAYOUT_KEYS, LAYOUT_NS } from '@/shared/layouts/layout.constants.ts';
import { notify } from '@/shared/notify/index.ts';

/** This bar's captcha-gated control, for {@link useCaptchaIntent}. */
const RESEND_CHALLENGE_KEY = 'email-verify-resend';

/**
 * App-shell notice shown when the signed-in user's email is not yet verified.
 * Sends a fresh sign-in code via `POST /auth/email/send-code` (public, same flow as `/login`).
 * Renders nothing once verified — or while the session context is still loading.
 *
 * The section bar's system-notice shape — the design's View-as pill ("use the
 * same pill for system notices", `shell.md:63`): a 44px dark pill the shell
 * stacks above the bottom tab bar, publishing its height through
 * `data-slot="notice-pill"`.
 */
export function EmailVerificationBanner() {
  const { t } = useTranslation(LAYOUT_NS);
  // Rendering nothing on a failed me/context hides the prompt from exactly the
  // users who need it, and looks identical to "already verified" (X-1). The
  // failure now arrives as a toast with a Retry; the banner keeps its own shape
  // rather than becoming an error strip that pushes the page down.
  const { data } = useMeContext({ notifyOnError: true });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  // `sending` is React state: two clicks in the same frame both read the stale
  // value and both send a code. This flips synchronously inside the handler
  // (agent-os/rules/fe-resilient-interactions.mdc section 1).
  const sendingRef = useRef(false);
  const turnstileReady = useTurnstileReady();
  const { ensureToken } = useCaptchaIntent();

  if (!data || data.user.isEmailVerified) return null;

  const keys = LAYOUT_KEYS.app.emailVerify;
  const email = data.user.email;

  function resendButtonLabel(): string {
    if (sent) return t(keys.sent);
    if (sending) return t(keys.sending);
    return t(keys.resend);
  }

  const resend = async () => {
    if (!email) return;
    if (sendingRef.current || sent) return;
    sendingRef.current = true;
    setSending(true);
    try {
      if (!(await ensureToken(RESEND_CHALLENGE_KEY, (line) => notify.error(line))))
        return;
      await authApi.emailVerificationCodeSend(email);
      setSent(true);
      notify.success(t(keys.notifySuccess));
    } catch (err) {
      notify.error(mapFrontendError(err));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  return (
    <div className="flex max-w-full flex-col items-center gap-2">
      <output
        data-testid="email-verify-banner"
        data-slot="notice-pill"
        className="bg-primary text-primary-foreground animate-dropdown-up pointer-events-auto flex h-11 max-w-full items-center gap-2.5 rounded-full ps-3.5 pe-1.5 shadow-(--elevation-menu)"
      >
        <Mail className="size-3.5 flex-none opacity-70" aria-hidden="true" />
        <span className="text-body min-w-0 truncate font-semibold">
          {t(keys.message)}
        </span>
        <Button
          variant="ghost"
          size="sm"
          data-slot="pill"
          className="bg-canvas text-foreground hover:bg-border h-8 flex-none rounded-full px-3"
          disabled={sending || sent || !turnstileReady}
          isLoading={sending || !turnstileReady}
          onClick={resend}
          data-testid="email-verify-resend"
        >
          {resendButtonLabel()}
        </Button>
      </output>
      {/* Resend is captcha-gated: an escalated Turnstile challenge sits under
          the pill, never inside it. */}
      <CaptchaSlot testId="email-verify-captcha-slot" />
    </div>
  );
}
