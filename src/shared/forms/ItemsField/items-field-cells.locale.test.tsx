import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { afterEach, describe, expect, it } from 'vitest';

import type { FormatLocaleTag } from '@/lib/i18n/intl-config.ts';
import { TooltipProvider } from '@/shared/components/ui/tooltip.tsx';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { ItemsNumberInput, ItemsQtyCell } from './items-field-cells.tsx';

const setLocale = (formatLocale: FormatLocaleTag) =>
  act(() => useLocaleStore.setState({ formatLocale }));
const stored = useLocaleStore.getState().formatLocale;
afterEach(() => setLocale(stored));

function Qty({ initial = 7, decimals = 3 }: { initial?: number; decimals?: number }) {
  const { control } = useForm({ defaultValues: { qty: initial } });
  const qty = useWatch({ control, name: 'qty' });
  return (
    <TooltipProvider>
      <ItemsQtyCell
        control={control}
        name="qty"
        label="Qty"
        testId="qty"
        min={0}
        decimals={decimals}
      />
      <output data-testid="held">{qty}</output>
    </TooltipProvider>
  );
}

/** Paise for money, the plain figure otherwise. */
function Cell({ initial = 0, money = false }: { initial?: number; money?: boolean }) {
  const [value, setValue] = useState(initial);
  return (
    <TooltipProvider>
      <ItemsNumberInput
        label="Rate"
        value={value}
        onValueChange={setValue}
        money={money}
        decimals={2}
      />
      <output data-testid="held">{value}</output>
    </TooltipProvider>
  );
}

const qty = () => screen.getByRole<HTMLInputElement>('spinbutton');
const cell = () => screen.getByRole<HTMLInputElement>('textbox');
const held = () => Number(screen.getByTestId('held').textContent);

describe.each(['typed', 'pasted'] as const)('a quantity %s in its own locale', (how) => {
  it.each([
    ['en-IN', '1,000', 1000],
    ['en-IN', '1,500', 1500],
    ['en-IN', '2.5', 2.5],
    ['en-IN', '0.75', 0.75],
    ['en-IN', '2,5', 2.5],
    ['de-DE', '1.500', 1500],
    ['de-DE', '1.250,5', 1250.5],
    ['de-DE', '0,5', 0.5],
    ['de-DE', '2.5', 2.5],
    ['fr-FR', '1 250,5', 1250.5],
    ['ar-SA', '١٬٢٥٠', 1250],
    ['ar-SA', '٢٫٥', 2.5],
    ['hi-IN', '१२५०', 1250],
  ] as const)('%s %s → %d', async (locale, text, value) => {
    setLocale(locale);
    const user = userEvent.setup();
    render(<Qty />);
    await user.click(qty());
    await (how === 'typed' ? user.keyboard(text) : user.paste(text));
    expect(held()).toBe(value);
    await user.tab();
    expect(held()).toBe(value);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['1,00', '1,50', '12,50'])(
    'refuses English %s in words (bug 53)',
    async (text) => {
      setLocale('en-IN');
      const user = userEvent.setup();
      render(<Qty />);
      await user.click(qty());
      await (how === 'typed' ? user.keyboard(text) : user.paste(text));
      expect(screen.queryByRole('alert')).toBeNull();
      await user.tab();
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a number');
      expect(qty()).toHaveValue(text);
      expect(held()).toBe(7);
    },
  );

  it.each([
    ['de-DE', '1.250,50', 125_050],
    ['de-DE', '1.250', 125_000],
    ['de-DE', '0,5', 50],
    ['fr-FR', '1 250,50', 125_050],
    ['en-IN', '1,250.50', 125_050],
    ['ar-SA', '١٬٢٥٠', 125_000],
    ['hi-IN', '१२५०', 125_000],
  ] as const)('%s %s → %d paise in a money cell', async (locale, text, paise) => {
    setLocale(locale);
    const user = userEvent.setup();
    render(<Cell money />);
    await user.click(cell());
    await (how === 'typed' ? user.keyboard(text) : user.paste(text));
    await user.tab();
    expect(held()).toBe(paise);
  });
});

describe('the round trip of a row’s cells', () => {
  it.each(
    (['de-DE', 'de-AT', 'fr-FR', 'en-IN', 'ar-SA', 'hi-IN'] as const).flatMap((locale) =>
      [1.5, 12.25, 1.125, 0.125, 1250.125, 1250].map(
        (figure) => [locale, figure] as const,
      ),
    ),
  )('%s %d, edited and put back', async (locale, figure) => {
    setLocale(locale);
    const user = userEvent.setup();
    const last = String(figure).slice(-1);
    const { unmount } = render(<Qty initial={figure} />);
    await user.type(qty(), '{Backspace}', { initialSelectionStart: 99 });
    await user.keyboard(last);
    await user.tab();
    expect(held()).toBe(figure);
    unmount();

    const money = Math.round(figure * 100) / 100;
    render(<Cell initial={money} />);
    await user.type(cell(), '{Backspace}', { initialSelectionStart: 99 });
    await user.keyboard(String(money).slice(-1));
    await user.tab();
    expect(held()).toBe(money);
  });
});

it('keeps the count when the locale changes under an open cell', async () => {
  setLocale('en-IN');
  const user = userEvent.setup();
  render(<Qty />);
  await user.click(qty());
  await user.keyboard('1,250');
  expect(held()).toBe(1250);
  setLocale('de-DE');
  await user.keyboard('{Backspace}0');
  expect(held()).toBe(1250);
  await user.tab();
  expect(qty()).toHaveValue('1250');
});

describe('typing in the middle of a cell keeps the caret', () => {
  it.each([
    ['12', '٣٤', 1342],
    ['12', '३४', 1342],
    ['125', ',7', 1725],
    ['1250', '{Backspace}9', 9250],
  ])('%s, then %s after the 1', async (initial, text, value) => {
    setLocale('en-IN');
    const user = userEvent.setup();
    const at = { initialSelectionStart: 1, initialSelectionEnd: 1 };
    const { unmount } = render(<Qty initial={Number(initial)} />);
    await user.type(qty(), text, at);
    expect(held()).toBe(value);
    unmount();

    render(<Cell initial={Number(initial)} />);
    await user.type(cell(), text, at);
    expect(held()).toBe(value);
  });
});

it.each([
  ['de-DE', '1.250'],
  ['en-IN', '1,250'],
] as const)('%s %s less its last key is 125 in every box', async (locale, text) => {
  setLocale(locale);
  const user = userEvent.setup();
  render(<Qty />);
  await user.click(qty());
  await user.keyboard(text);
  expect(qty()).toHaveValue('1250');
  await user.keyboard('{Backspace}');
  await user.tab();
  expect(held()).toBe(125);
});
