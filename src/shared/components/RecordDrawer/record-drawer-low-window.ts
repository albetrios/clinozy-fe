import { type RefObject, useEffect } from 'react';

/** A low window, as the stylesheet's `low` variant has it (`index.css`; pinned by a test). */
export const LOW_WINDOW_QUERY = '(max-height: 30rem)';

/**
 * Keeps the field being filled in view when the phone is turned: another part of the drawer
 * scrolls on a low window, so its place is lost at the turn. Waits a frame, for the turned
 * layout; anything else than a control inside `regionRef` is left alone.
 */
export function useFocusInViewOnTurn(regionRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(LOW_WINDOW_QUERY);
    let frame = 0;
    const onTurn = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const focused = document.activeElement;
        if (focused && regionRef.current?.contains(focused)) {
          focused.scrollIntoView({ block: 'nearest' });
        }
      });
    };
    query.addEventListener('change', onTurn);
    return () => {
      cancelAnimationFrame(frame);
      query.removeEventListener('change', onTurn);
    };
  }, [regionRef]);
}
