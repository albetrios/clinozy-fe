import { useSyncExternalStore } from 'react';

import { isTurnstileCaptchaGateActive } from '@/shared/auth/captcha/captcha-config.ts';
import {
  hasTurnstileFailed,
  peekTurnstileToken,
  subscribeTurnstileToken,
} from '@/shared/auth/captcha/turnstile-token-store.ts';

/**
 * Whether a captcha-gated button may be pressed: its token is minted, or the check failed and the
 * press will say so and try it again (`useCaptchaIntent`) — never a button that waits for ever.
 * Returns `true` immediately when captcha is off or the dev provider is active.
 */
export function useTurnstileReady(): boolean {
  const gateActive = isTurnstileCaptchaGateActive();

  const settled = useSyncExternalStore(
    subscribeTurnstileToken,
    () => Boolean(peekTurnstileToken()) || hasTurnstileFailed(),
    () => true,
  );

  return !gateActive || settled;
}
