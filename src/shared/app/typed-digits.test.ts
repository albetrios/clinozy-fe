import { afterEach, describe, expect, it } from 'vitest';

import { takeTypedDigits } from './typed-digits.ts';

/** A box with the caret at `|`, then what React writes into it. */
async function caretAfter(typed: string, shown?: string) {
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  input.value = typed.split('|').join('');
  input.setSelectionRange(typed.indexOf('|'), typed.indexOf('|'));
  const text = takeTypedDigits(input);
  if (shown !== undefined) input.value = shown;
  await Promise.resolve();
  const at = input.selectionStart ?? -1;
  return [text, `${input.value.slice(0, at)}|${input.value.slice(at)}`];
}

afterEach(() => document.body.replaceChildren());

describe('takeTypedDigits', () => {
  it('folds in place and leaves the caret where it was', async () => {
    expect(await caretAfter('1٢|5')).toEqual(['125', '12|5']);
    expect(await caretAfter('1\u200f٢|5')).toEqual(['125', '12|5']);
  });

  it.each([
    ['1,|250', '1250', '1|250'],
    ['98 7|65432', '98765 432', '987|65 432'],
    ['1 250.|50', '1250,50', '1250,|50'],
    ['1250.|50', '1250,50', '1250,|50'],
    ['1250|', '1250', '1250|'],
  ])('%s written as %s', async (typed, shown, caret) => {
    expect((await caretAfter(typed, shown))[1]).toBe(caret);
  });
});
