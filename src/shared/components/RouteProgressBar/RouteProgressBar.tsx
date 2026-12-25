import { useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { LOCALE_KEYS, LOCALE_NS } from '@/lib/i18n/locale.constants.ts';

/**
 * Thin top-edge progress bar shown while the router resolves a navigation
 * (beforeLoad guards, loaders, lazy chunks). Gives feedback for in-app
 * transitions — e.g. switching organizations — WITHOUT blanking the page to a
 * full-screen spinner, so the current screen stays put until the next is ready.
 * Indeterminate — a `progressbar` with no value, which assistive technology
 * already reads as work under way (no `aria-busy`); honours reduced-motion via
 * the global rule.
 */
export function RouteProgressBar() {
  const { t } = useTranslation(LOCALE_NS);
  const isNavigating = useRouterState({ select: (s) => s.status === 'pending' });
  if (!isNavigating) return null;
  return (
    <div
      role="progressbar"
      aria-label={t(LOCALE_KEYS.loadingPage)}
      data-testid="route-progress"
      className="z-alert pointer-events-none fixed inset-x-0 top-0 h-0.5 overflow-hidden"
    >
      <div className="bg-primary h-full w-2/5 animate-[route-progress_1.1s_ease-in-out_infinite] rounded-e-full" />
    </div>
  );
}
