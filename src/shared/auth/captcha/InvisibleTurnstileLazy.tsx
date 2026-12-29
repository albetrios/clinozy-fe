import { type ComponentType, type ReactElement, useEffect, useState } from 'react';

import { setTurnstileFailed, setTurnstileResetHandler } from './turnstile-token-store.ts';

/**
 * {@link InvisibleTurnstile}, fetched right after the app mounts: it draws nothing on the first
 * paint, so its code does not belong there.
 *
 * Its own file can fail to load like Cloudflare's. Then the check counts as failed, which the
 * pressed button says (`useCaptchaIntent`), and the next press fetches it again.
 */
export function InvisibleTurnstileLazy(): ReactElement | null {
  const [Widget, setWidget] = useState<ComponentType | null>(null);
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is a re-run trigger, not a read
  useEffect(() => {
    let cancelled = false;
    const tryAgain = () => setAttempt((count) => count + 1);
    async function load() {
      try {
        const { InvisibleTurnstile } = await import('./InvisibleTurnstile.tsx');
        if (!cancelled) setWidget(() => InvisibleTurnstile);
      } catch {
        if (cancelled) return;
        setTurnstileResetHandler(tryAgain);
        setTurnstileFailed(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return Widget && <Widget />;
}
