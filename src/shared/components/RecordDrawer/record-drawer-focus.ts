import { type RefObject, useRef } from 'react';

import { useOpenerFocus } from '@/shared/hooks/useOpenerFocus/index.ts';

/**
 * Focus starts on the title (`_patterns.md:38`, §7.2) — or on what the screen
 * names instead — and goes back to whatever opened the drawer. The
 * record drawer and the drawers of its family (Day close) hand these to their
 * sheet.
 */
export function useDrawerTitleFocus(initialFocusRef?: RefObject<HTMLElement | null>) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { remember, giveBack } = useOpenerFocus();
  return {
    titleRef,
    onOpenAutoFocus: (event: Event) => {
      remember();
      event.preventDefault();
      (initialFocusRef?.current ?? titleRef.current)?.focus();
    },
    onCloseAutoFocus: giveBack,
  };
}
