/**
 * Scrolls an element onto the visible part of its scroll box, and leaves the page alone when it is
 * there already. For a message that appears where the person may not be looking — the error of a
 * long form. The jump is immediate, so it needs no reduced-motion variant.
 */
export function revealInView(element: HTMLElement | null): void {
  // jsdom has no `scrollIntoView`.
  element?.scrollIntoView?.({ block: 'nearest' });
}
