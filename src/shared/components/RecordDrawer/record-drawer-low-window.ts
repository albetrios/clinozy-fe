import { type RefObject, useEffect } from 'react';

/** A low window, as the stylesheet's `low` variant has it (`index.css`; pinned by a test). */
export const LOW_WINDOW_QUERY = '(max-height: 30rem)';

/** A turn across `md` lays the fields out anew over a few frames: the place is held this long. */
const TURN_SETTLE_MS = 300;

/** The drawer's scrollers: the region on a low window, else the body inside it. */
function scrollersOf(region: HTMLElement): HTMLElement[] {
  return [region, ...region.children].filter(
    (element): element is HTMLElement =>
      element instanceof HTMLElement && element.scrollHeight > element.clientHeight,
  );
}

/**
 * Keeps the drawer's place when the phone is turned: another part of it scrolls on a low window,
 * so the place would be lost at the turn. The field being filled comes back into view; without
 * one the new scroller goes as far down as the old one was. Waits for the turned layout.
 */
export function useKeepPlaceOnTurn(regionRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(LOW_WINDOW_QUERY);
    let frame = 0;
    /** How far down the drawer was scrolled last, 0 to 1. */
    let place = 0;
    let wasLow = query.matches;
    const onScroll = ({ target }: Event) => {
      const region = regionRef.current;
      // The turned layout moves the scrollers before the turn is heard: that is no scrolling.
      if (query.matches !== wasLow) return;
      if (!region || !(target instanceof HTMLElement)) return;
      if (target !== region && target.parentElement !== region) return;
      place = target.scrollTop / Math.max(1, target.scrollHeight - target.clientHeight);
    };
    const restore = (kept: number) => {
      const region = regionRef.current;
      if (!region) return;
      for (const scroller of scrollersOf(region)) {
        scroller.scrollTop = kept * (scroller.scrollHeight - scroller.clientHeight);
      }
      const focused = document.activeElement;
      if (focused && region.contains(focused)) {
        focused.scrollIntoView({ block: 'nearest' });
      }
    };
    const onTurn = () => {
      const kept = place;
      wasLow = query.matches;
      const settled = performance.now() + TURN_SETTLE_MS;
      const follow = () => {
        restore(kept);
        if (performance.now() < settled) frame = requestAnimationFrame(follow);
      };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
    };
    // Scroll events do not bubble, and the drawer's parts come and go: heard on the way down.
    document.addEventListener('scroll', onScroll, true);
    query.addEventListener('change', onTurn);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', onScroll, true);
      query.removeEventListener('change', onTurn);
    };
  }, [regionRef]);
}
