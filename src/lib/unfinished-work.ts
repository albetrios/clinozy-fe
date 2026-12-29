/**
 * Whether reloading the page now would lose something the person made — the one
 * question both automatic reloads ask before they act (the version check and the
 * stale-chunk recovery in `core/version`).
 *
 * @remarks
 * Work is held while a field is focused, while a drawer or dialog with a form is
 * open, and while any screen holds it ({@link holdUnfinishedWork}): a guarded
 * edit, kept text, a write on its way. A surface without a form control holds
 * nothing, which is what tells a loaded drawer from one whose chunk never
 * arrived: its placeholder and its failure card draw no control. On the entry
 * chunk, so it stays a few lines.
 */

import { isAppSplashActive } from './app-splash.ts';
import { isEditableElementFocused } from './editable-focus.ts';

/** The open surfaces a form lives in; the command palette and popovers are not among them. */
const FORM_SURFACES = [
  'sheet-content',
  'drawer-content',
  'alert-dialog-content',
  'photo-viewer',
]
  .map((slot) => `[data-slot="${slot}"]:not([data-state="closed"])`)
  .join();

/** What makes a surface a form; folded step cards count, their fields are not mounted. */
const FORM_CONTROLS =
  'input,textarea,select,[contenteditable],[role="combobox"],[role="radio"],[role="checkbox"],[role="switch"],[role="spinbutton"],[data-slot="accordion-trigger"]';

const holds = new Set<symbol>();

/**
 * Say that work is unfinished until the returned function is called; calling it
 * again changes nothing. For what the page itself does not show: text outside a
 * drawer, a write still on its way.
 */
export function holdUnfinishedWork(): () => void {
  const hold = Symbol('unfinished work');
  holds.add(hold);
  return () => {
    holds.delete(hold);
  };
}

/** True while a reload would lose work; never on the boot splash, where there is none yet. */
export function hasUnfinishedWork(): boolean {
  if (isAppSplashActive()) return false;
  if (holds.size > 0 || isEditableElementFocused()) return true;
  return [...document.querySelectorAll(FORM_SURFACES)].some(
    (surface) => surface.querySelector(FORM_CONTROLS) !== null,
  );
}
