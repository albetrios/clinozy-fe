import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import type { FormatLocaleTag } from '@/lib/i18n/intl-config.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { DrawerNumberInput, DrawerStepper } from './drawer-number-controls.tsx';

const setLocale = (formatLocale: FormatLocaleTag) =>
  act(() => useLocaleStore.setState({ formatLocale }));
const stored = useLocaleStore.getState().formatLocale;
afterEach(() => setLocale(stored));

function Money({ initial = '', decimals = 2 }: { initial?: string; decimals?: number }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DrawerNumberInput
        aria-label="Amount"
        value={value}
        onValueChange={setValue}
        decimals={decimals}
      />
      <output data-testid="held">{value}</output>
    </>
  );
}

function Stepped({ initial = 1, decimals = 2 }: { initial?: number; decimals?: number }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DrawerStepper
        aria-label="Percent"
        value={value}
        onValueChange={setValue}
        max={99_999}
        decimals={decimals}
      />
      <output data-testid="held">{value}</output>
    </>
  );
}

const box = () => screen.getByRole<HTMLInputElement>('textbox');
const held = () => Number(screen.getByTestId('held').textContent);

const FIGURES: [FormatLocaleTag, string, number, string][] = [
  ['de-DE', '1250,50', 1250.5, '1250,5'],
  ['de-DE', '1.250', 1250, '1250'],
  ['de-DE', '1.250,50', 1250.5, '1250,5'],
  ['de-DE', '0,5', 0.5, '0,5'],
  ['de-DE', '12.5', 12.5, '12,5'],
  ['de-DE', '1250.50', 1250.5, '1250,5'],
  ['fr-FR', '1 250,50', 1250.5, '1250,5'],
  ['fr-FR', '3500,50', 3500.5, '3500,5'],
  ['en-IN', '1,250.50', 1250.5, '1250.5'],
  ['en-IN', '12.5', 12.5, '12.5'],
  ['hi-IN', '1,250.50', 1250.5, '1250.5'],
  ['hi-IN', '१२५०', 1250, '1250'],
  ['ar-SA', '١٢٥٠', 1250, '1250'],
  ['ar-SA', '١٬٢٥٠', 1250, '1250'],
  ['ar-SA', '١٬٢٥٠٫٥', 1250.5, '1250.5'],
];

describe.each(['typed', 'pasted'] as const)('a figure %s in its own locale', (how) => {
  it.each(FIGURES)('%s %s → %d in a money box', async (locale, text, value, rest) => {
    setLocale(locale);
    const user = userEvent.setup();
    render(<Money />);
    await user.click(box());
    await (how === 'typed' ? user.keyboard(text) : user.paste(text));
    expect(held()).toBe(value);
    await user.tab();
    expect(held()).toBe(value);
    expect(box().value.replace(/0$/, '')).toBe(rest.replace(/0$/, ''));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(FIGURES)('%s %s → %d in a stepper', async (locale, text, value, rest) => {
    setLocale(locale);
    const user = userEvent.setup();
    render(<Stepped />);
    await user.click(box());
    await (how === 'typed' ? user.keyboard(text) : user.paste(text));
    await user.tab();
    expect(held()).toBe(value);
    expect(box()).toHaveValue(rest);
  });
});

describe('the round trip: what a box shows, it reads back the same', () => {
  const LOCALES: FormatLocaleTag[] = [
    'de-DE',
    'de-AT',
    'fr-FR',
    'en-IN',
    'ar-SA',
    'hi-IN',
  ];
  const cases = LOCALES.flatMap((locale) =>
    ['1.5', '12.25', '1.125', '0.125', '1250.125', '1250', '1000'].map(
      (figure) => [locale, figure] as const,
    ),
  );

  it.each(cases)('%s %s, edited and put back', async (locale, figure) => {
    setLocale(locale);
    const user = userEvent.setup();
    const { unmount } = render(<Money initial={figure} decimals={3} />);
    await user.type(box(), '{Backspace}', { initialSelectionStart: 99 });
    await user.keyboard(figure.slice(-1));
    expect(held()).toBe(Number(figure));
    await user.tab();
    expect(held()).toBe(Number(figure));
    unmount();

    render(<Stepped initial={Number(figure)} decimals={3} />);
    await user.type(box(), '{Backspace}', { initialSelectionStart: 99 });
    await user.keyboard(figure.slice(-1));
    await user.tab();
    expect(held()).toBe(Number(figure));
  });
});

describe('what is not clear is kept and said', () => {
  it.each([
    ['en-IN', '1,00'],
    ['en-IN', '12,50'],
    ['fr-FR', '1.250'],
    ['de-DE', '1,250.50'],
    ['de-DE', '5a5'],
  ] as const)('%s %s', async (locale, text) => {
    setLocale(locale);
    const user = userEvent.setup();
    render(<Money initial="700" />);
    await user.click(box());
    await user.paste(text);
    await user.tab();
    expect(screen.getByRole('alert')).toBeVisible();
    expect(held()).toBe(700);
  });

  it('says nothing of a whole box’s German group while it is typed', async () => {
    setLocale('de-DE');
    const user = userEvent.setup();
    render(<Money decimals={0} />);
    await user.type(box(), '1.25');
    expect(screen.queryByRole('alert')).toBeNull();
    await user.keyboard('0');
    expect(held()).toBe(1250);
    await user.tab();
    await user.clear(box());
    await user.type(box(), '1.2');
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number');
    expect(held()).toBe(1250);
  });
});

describe('sums, in the locale', () => {
  it.each([
    ['de-DE', '1,5k', 1500],
    ['de-DE', '1.500+300', 1800],
    ['en-IN', '1,500+300', 1800],
    ['ar-SA', '١٥٠٠+٣٠٠', 1800],
  ] as const)('%s %s → %d', async (locale, text, value) => {
    setLocale(locale);
    const user = userEvent.setup();
    render(<Money />);
    await user.type(box(), text);
    expect(held()).toBe(value);
    await user.tab();
    expect(box()).toHaveValue(String(value));
  });
});

describe('the locale changed while a box is open', () => {
  it.each([
    ['en-IN', '1250.5', 'de-DE'],
    ['de-DE', '1250,5', 'en-IN'],
    ['de-DE', '1.25', 'en-IN'],
    ['en-IN', '1,500+300', 'de-DE'],
  ] as const)('%s %s keeps its figure in %s', async (from, text, to) => {
    setLocale(from);
    const user = userEvent.setup();
    render(<Money />);
    await user.type(box(), text);
    const before = held();
    setLocale(to);
    expect(held()).toBe(before);
    // Typing goes on from what the box shows now.
    await user.keyboard('{Backspace}');
    await user.keyboard(String(before).slice(-1));
    expect(held()).toBe(before);
    await user.tab();
    expect(held()).toBe(before);
  });
});

describe('typing in the middle of a figure keeps the caret', () => {
  const at = (index: number) => ({
    initialSelectionStart: index,
    initialSelectionEnd: index,
  });

  it.each([
    ['en-IN', '15', '٢٣', 1235],
    ['de-DE', '15', '२३', 1235],
    ['fr-FR', '15', '٢٣', 1235],
    ['ar-SA', '15', '٢٣', 1235],
    ['en-IN', '15', '23', 1235],
    // The group's mark goes, the caret stays: 1|250 → 1,|250 → 17250.
    ['en-IN', '1250', ',7', 17_250],
    ['de-DE', '1250', '.7', 17_250],
  ] as const)('%s %s, then %s after the 1', async (locale, initial, text, value) => {
    setLocale(locale);
    const user = userEvent.setup();
    const { unmount } = render(<Money initial={initial} />);
    await user.type(box(), text, at(1));
    expect(held()).toBe(value);
    unmount();

    render(<Stepped initial={Number(initial)} />);
    await user.type(box(), text, at(1));
    expect(held()).toBe(value);
  });
});

it.each(['२ लाख', '2 लाख'])('reads %s as two lakh, typed or pasted', async (text) => {
  const user = userEvent.setup();
  render(<Money />);
  await user.type(box(), text);
  expect(held()).toBe(200_000);
  await user.clear(box());
  await user.paste(text);
  expect(held()).toBe(200_000);
});

it.each(['2 करोड़', '२ करोड', '2 crore', '2 हज़ार'])(
  'refuses %s, never 2',
  async (text) => {
    const user = userEvent.setup();
    render(<Money initial="700" />);
    await user.clear(box());
    await user.type(box(), text);
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number');
    expect(held()).toBe(700);
  },
);
