import { platformConfig } from '@/core/config/env.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * Report a React error boundary failure with component stack linkage.
 * Lazy-imports Sentry to keep the entry preload graph lean.
 *
 * Kept apart from `sentry.ts` because the root error boundary (`App.tsx`) is entry-resident: this
 * small reporter rides the first paint, while the Sentry init — integrations, filters, context
 * sync — loads behind an `import()` from `main.tsx` once the app is idle.
 */
export function reportReactError(
  error: unknown,
  errorInfo: { componentStack?: string | null },
): void {
  if (!platformConfig.sentryDsn) return;

  import('@sentry/react')
    .then((Sentry) => {
      const user = useAuthStore.getState().user;
      const org = useOrganizationStore.getState();

      Sentry.withScope((scope) => {
        if (user) scope.setUser({ id: user.id });
        if (org.organizationId) {
          scope.setTag('organization_id', org.organizationId);
          scope.setTag('organization_slug', org.organizationSlug ?? 'unknown');
        }
        Sentry.captureReactException(error, {
          componentStack: errorInfo.componentStack ?? '',
        });
      });
    })
    .catch(() => {
      /* error reporting must never throw */
    });
}
