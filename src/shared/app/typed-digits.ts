import { foldDigits } from '@/lib/number-marks.ts';

/** How many digits a text has. */
const digitCount = (text: string) => text.replace(/\D/g, '').length;

/** The place in `text` after its first `count` digits. */
function afterDigits(text: string, count: number): number {
  let left = count;
  let at = 0;
  while (left > 0 && at < text.length) {
    if (/\d/.test(text.charAt(at))) left -= 1;
    at += 1;
  }
  return at;
}

/**
 * What was typed in a digits box, any script's digits as 0–9 — folded in place first, so the box
 * React writes is the one already there. A box that then shows it another way (a group's mark
 * dropped, a mobile spaced) would send the caret to its end and the next digit with it: the caret
 * goes back behind the digits it stood behind. Call it first in the box's `onChange`.
 */
export function takeTypedDigits(input: HTMLInputElement): string {
  const { value, selectionStart, selectionEnd } = input;
  const typed = foldDigits(value);
  const caret = foldDigits(value.slice(0, selectionStart ?? value.length)).length;
  if (typed !== value) {
    const end = foldDigits(value.slice(0, selectionEnd ?? value.length)).length;
    input.value = typed;
    input.setSelectionRange(caret, end);
  }
  if (caret < typed.length) {
    const before = typed.slice(0, caret);
    // After React has written the box.
    queueMicrotask(() => {
      const shown = input.value;
      if (shown === typed || input.ownerDocument.activeElement !== input) return;
      let at = afterDigits(shown, digitCount(before));
      // Behind a decimal mark, not in front of it.
      if (at < caret && /[^\d\s]$/.test(before) && /[.,]/.test(shown.charAt(at))) at += 1;
      input.setSelectionRange(at, at);
    });
  }
  return typed;
}
