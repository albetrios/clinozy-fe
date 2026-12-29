import { useTranslation } from 'react-i18next';

import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';

/** Props of {@link FieldFailure}. */
export interface FieldFailureProps {
  failure: LoadFailure;
  /** What the field could not load ("Couldn’t load the open bills"); a refusal gives its own reason. */
  message: string;
  testId: string;
}

/**
 * A drawer field whose choices could not be read: one line in the field's place — what could not
 * be loaded and "Retry", or why the member may not read it, with no button.
 */
export function FieldFailure({ failure, message, testId }: FieldFailureProps) {
  const { t } = useTranslation(APP_NS);
  return (
    <span role="alert" className="flex flex-wrap items-center gap-2" data-testid={testId}>
      {/* Out while it is read again, so a second failure is announced too. */}
      <span className="text-caption text-destructive" key={String(failure.isRetrying)}>
        {failure.onRetry ? message : failure.message}
      </span>
      {failure.onRetry ? (
        <button
          type="button"
          // `aria-disabled`, not `disabled`: a disabled button drops the focus.
          onClick={failure.isRetrying ? undefined : failure.onRetry}
          aria-disabled={failure.isRetrying || undefined}
          data-testid={`${testId}-retry`}
          className="text-caption text-foreground font-medium underline underline-offset-2 aria-disabled:opacity-50"
        >
          {t(APP_KEYS.lists.retry)}
        </button>
      ) : null}
    </span>
  );
}
