import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { organizationPicker } from '@/lib/routes/index.ts';
import { logout } from '@/shared/auth/service.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { settingsHash } from '@/shared/components/SettingsModal/settings-hash-grammar.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { reportError } from '@/shared/errors/errorHandler.ts';
import { useMfaStatus } from '@/shared/hooks/useMfa/index.ts';
import { Lock } from '@/shared/icons/index.ts';

import { FALLBACK_BUTTON_CLASS, FallbackState } from './RouteErrorBoundary.tsx';

/**
 * The route's answer to clinozy-be's 403 `mfa_required`: the clinic's owner requires two-factor
 * authentication and this session has not proved it. Before this the refusal fell through to "This
 * page hit an error" and its Try again, which only asked again.
 *
 * @remarks
 * - **No 2FA yet** — "Set up two-factor authentication" opens Settings → Security over this page.
 *   Confirming the new app proves 2FA on this session (clinozy-be marks it), so the moment the 2FA
 *   read turns from off to on, `onRetry` runs the route again and the switch lands in the clinic.
 * - **2FA on, this sign-in skipped it** — nothing in Settings proves it, so "Sign in again" ends
 *   the session; the next sign-in asks for the code.
 * - Until the 2FA read answers (or when it fails) the set-up path shows: it is the common case and
 *   never strands anyone, since Settings → Security says what is on.
 * - The way out is the clinic picker: another clinic may ask for no 2FA.
 */
export function TwoFactorRequired({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { t } = useTranslation(SETTINGS_NS);
  const { t: tErrors } = useTranslation(ERRORS_NS);
  const keys = SETTINGS_KEYS.security.teamTwoFactor;
  const navigate = useNavigate();
  const enabled = useMfaStatus().data;
  const hasTwoFactor = enabled === true;
  /** The 2FA read said off on this screen, so a later "on" is the set-up just finished. */
  const sawOff = useRef(false);
  const [signingOut, setSigningOut] = useState(false);
  // `logout()` is single-flight underneath; the ref only stops a double press from
  // flipping the busy label twice (house rule 1).
  const signOutRef = useRef(false);

  useEffect(() => {
    if (enabled === false) {
      sawOff.current = true;
    } else if (enabled === true && sawOff.current) {
      sawOff.current = false;
      onRetry();
    }
  }, [enabled, onRetry]);

  const openSecurity = () => {
    // The page keeps its search: closing Settings comes back to exactly where it opened.
    void navigate({
      to: '.',
      hash: settingsHash('account', 'security'),
      search: (previous) => previous,
    });
  };

  const signInAgain = () => {
    if (signOutRef.current) return;
    signOutRef.current = true;
    setSigningOut(true);
    void logout()
      // `logout()` clears local state in a `finally`, so this is where even that threw:
      // report it; the button comes back for another try.
      .catch((error: unknown) =>
        reportError(error, { scope: 'route-error.two-factor-sign-out' }),
      )
      .finally(() => {
        signOutRef.current = false;
        setSigningOut(false);
      });
  };

  return (
    <FallbackState
      testId="route-error-two-factor"
      className="min-h-[50vh] justify-center py-16"
      tone="stone"
      icon={<Lock />}
      emblem="locked"
      title={t(keys.title)}
      description={t(hasTwoFactor ? keys.bodyEnabled : keys.body)}
      actions={
        <>
          {hasTwoFactor ? (
            <Button
              onClick={signInAgain}
              disabled={signingOut}
              aria-busy={signingOut}
              className={FALLBACK_BUTTON_CLASS}
              data-testid="route-error-two-factor-sign-in"
            >
              {signingOut ? tErrors(ERRORS_KEYS.route.signingOut) : t(keys.signInAgain)}
            </Button>
          ) : (
            <Button
              onClick={openSecurity}
              className={FALLBACK_BUTTON_CLASS}
              data-testid="route-error-two-factor-set-up"
            >
              {t(keys.setUp)}
            </Button>
          )}
          <Button variant="outline" asChild className={FALLBACK_BUTTON_CLASS}>
            <Link {...organizationPicker()} data-testid="route-error-two-factor-switch">
              {tErrors(ERRORS_KEYS.suspended.switchOrganization)}
            </Link>
          </Button>
        </>
      }
    />
  );
}
