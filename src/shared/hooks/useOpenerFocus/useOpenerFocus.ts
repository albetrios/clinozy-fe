import { useRef } from 'react';

/**
 * What a drawer or a confirm opened from: the focused element — or, when that is a row of a menu,
 * the menu's button. The row leaves the page with its menu, so focus could never go back to it.
 * Radix names the button on the menu itself (`aria-labelledby`); a submenu's "button" is a row of
 * the menu above it, so the walk goes up to the one that stays.
 */
function openerElement(): HTMLElement | null {
  let opener = document.activeElement;
  let menu = opener?.closest('[role="menu"]');
  while (menu) {
    const trigger = document.getElementById(menu.getAttribute('aria-labelledby') ?? '');
    if (!trigger) break;
    opener = trigger;
    menu = trigger.closest('[role="menu"]');
  }
  return opener instanceof HTMLElement ? opener : null;
}

/**
 * Focus goes back to whatever opened a drawer or a confirm. They open from state or from the URL,
 * not from a Radix trigger, so Radix has nothing to hand focus back to and it fell to `<body>`.
 * Call `remember` as it opens and `giveBack` as it closes; an opener that has left the page (a
 * deleted row) leaves focus to Radix.
 */
export function useOpenerFocus() {
  const openerRef = useRef<HTMLElement | null>(null);
  return {
    remember: () => {
      openerRef.current = openerElement();
    },
    giveBack: (event: Event) => {
      const opener = openerRef.current;
      if (!opener?.isConnected) return;
      event.preventDefault();
      opener.focus();
    },
  };
}
