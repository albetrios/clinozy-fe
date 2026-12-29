import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { Spinner } from '@/shared/components/ui/spinner.tsx';
import { AlertTriangle } from '@/shared/icons/index.ts';

interface RetryErrorProps {
  message?: string;
  /** Read it again; without it there is no button (the member has no access). */
  onRetry?: () => void;
  isRetrying?: boolean;
}

/** The boxes around an element, the closest first. */
function boxesAround(element: HTMLElement): HTMLElement[] {
  const boxes: HTMLElement[] = [];
  for (let box = element.parentElement; box; box = box.parentElement) boxes.push(box);
  return boxes;
}

/** Focuses the closest of the boxes still on the page, unless something else has the focus by now. */
function focusClosest(boxes: readonly HTMLElement[]) {
  const box = boxes.find((candidate) => candidate.isConnected);
  if (!box || box === document.body || document.activeElement !== document.body) return;
  if (!box.hasAttribute('tabindex')) box.tabIndex = -1;
  box.focus({ preventScroll: true });
}

/**
 * Leaves the focus where the content was: "Try again" goes when the content comes, and a keyboard
 * or screen-reader user would start again from the top of the page.
 */
function useFocusKept() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      const boxes = boxesAround(element);
      // Once this commit has put the content in.
      queueMicrotask(() => focusClosest(boxes));
    };
  }, []);
  return ref;
}

/** How many times the read has failed: a second failure is said again, though its words are the same. */
function useFailureRound(isRetrying: boolean): number {
  const [state, setState] = useState({ isRetrying, round: 0 });
  if (state.isRetrying !== isRetrying) {
    setState({ isRetrying, round: isRetrying ? state.round : state.round + 1 });
  }
  return state.round;
}

/**
 * What stands in place of a list, a card or a drawer that could not be read — spread a
 * `LoadFailure` into it: the design's 40px empty-state tile in the blush tone of trouble, the
 * 12.5px muted line, and "Try again" when reading again can help. The button stays, busy, while
 * it is read again.
 */
export function RetryError({ message, onRetry, isRetrying = false }: RetryErrorProps) {
  const { t } = useTranslation(ERRORS_NS);
  const displayMessage = message ?? t(ERRORS_KEYS.route.generic);
  const ref = useFocusKept();
  const round = useFailureRound(isRetrying);

  return (
    <div
      ref={ref}
      role="alert"
      data-testid="retry-error"
      className="flex flex-col items-center gap-3 px-4 py-12 text-center"
    >
      <span
        aria-hidden="true"
        className="bg-tone-blush text-tone-blush-foreground flex size-10 items-center justify-center rounded-xl"
      >
        <AlertTriangle className="size-4.5" />
      </span>
      <p key={round} className="text-muted-foreground text-detail max-w-80 text-pretty">
        {displayMessage}
      </p>
      {onRetry ? (
        // `aria-disabled`, not `disabled`: a disabled button drops the focus.
        <Button
          onClick={isRetrying ? undefined : onRetry}
          aria-disabled={isRetrying || undefined}
          aria-busy={isRetrying || undefined}
          className="aria-disabled:opacity-50"
          data-testid="retry-button"
        >
          {isRetrying ? <Spinner /> : null}
          {t(ERRORS_KEYS.frontend.query.retry)}
        </Button>
      ) : null}
    </div>
  );
}
