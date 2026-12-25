import { useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { holdAppSplash } from '@/lib/app-splash.ts';
import { LOCALE_KEYS, LOCALE_NS } from '@/lib/i18n/locale.constants.ts';
import { BrandLoader } from '@/shared/components/BrandLoader/index.ts';
import { useAppSplashActive } from '@/shared/hooks/useAppSplashActive/index.ts';

/**
 * Full-page branded loader used during app bootstrap and auth checks. While the
 * HTML `#app-splash` overlay is still visible, this returns null AND holds the
 * splash up, so bootstrap shows one continuous loading screen instead of the
 * splash fading out and this popping back in a frame later. After the splash
 * eases out, this takes over for Suspense boundaries.
 *
 * This is `fixed inset-0` with an opaque background — it OWNS the viewport. Never
 * render it as a sibling of content the user still needs: it paints over its own
 * neighbours, which is how the auth screen's "use email instead" button ended up
 * on screen but unclickable (LOGIN-1). For a loader that shares a surface, use
 * {@link BrandLoader}, the same visual without the overlay.
 */
export function FullPageSpinner() {
  const { t } = useTranslation(LOCALE_NS);
  // Turns false only if the splash gave up waiting (MAX_HOLD_MS) — then this
  // loader has to become visible, since the overlay it was hiding behind is gone.
  const splashActive = useAppSplashActive();

  // Layout effect, not effect: the hold has to be registered before the browser
  // paints, because main.tsx requests the dismissal from a post-paint rAF pair.
  useLayoutEffect(() => {
    if (!splashActive) return;
    return holdAppSplash();
  }, [splashActive]);

  if (splashActive) return null;

  return (
    <output
      aria-label={t(LOCALE_KEYS.loading)}
      data-testid="full-page-spinner"
      className="bg-background z-page fixed inset-0 flex flex-col items-center justify-center overflow-hidden"
    >
      <BrandLoader />
      <span className="sr-only">Loading…</span>
    </output>
  );
}
