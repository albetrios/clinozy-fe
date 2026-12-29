import { type RefObject, useEffect } from 'react';

/** A low window, as the stylesheet's `low` variant has it (`index.css`; pinned by a test). */
export const LOW_WINDOW_QUERY = '(max-height: 30rem)';

/** A turn across `md` lays the fields out anew over a few frames: the place is held this long. */
const TURN_SETTLE_MS = 300;

/** What starts a scroll by hand. */
const OWN_SCROLL_EVENTS = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;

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
    /** Whose place it is: a drawer opened anew starts at its top. */
    let measured: HTMLElement | null = null;
    let wasLow = query.matches;
    const measure = () => {
      // The turned layout moves the scrollers before the turn is heard: that is no scrolling.
      if (query.matches !== wasLow || !regionRef.current) return;
      measured = regionRef.current;
      const [scroller] = scrollersOf(measured);
      place = scroller
        ? scroller.scrollTop / (scroller.scrollHeight - scroller.clientHeight)
        : 0;
    };
    // A press may open a longer step or the other pane, which moves the end, not the scroller.
    let opened = 0;
    const onPress = () => {
      clearTimeout(opened);
      opened = window.setTimeout(measure, TURN_SETTLE_MS);
    };
    // The person's own scroll wins over the place being held.
    const letGo = () => cancelAnimationFrame(frame);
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
      const kept = measured === regionRef.current ? place : 0;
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
    document.addEventListener('scroll', measure, true);
    document.addEventListener('click', onPress, true);
    for (const type of OWN_SCROLL_EVENTS) document.addEventListener(type, letGo, true);
    query.addEventListener('change', onTurn);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(opened);
      document.removeEventListener('scroll', measure, true);
      document.removeEventListener('click', onPress, true);
      for (const type of OWN_SCROLL_EVENTS)
        document.removeEventListener(type, letGo, true);
      query.removeEventListener('change', onTurn);
    };
  }, [regionRef]);
}
