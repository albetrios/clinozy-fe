import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import { type QuickFillItem, QuickFillRow } from './QuickFillRow.tsx';

const items = (onSelect = vi.fn()): QuickFillItem[] => [
  {
    id: 'single',
    label: 'Single session',
    tone: 'sage',
    description: 'One session',
    onSelect,
  },
  { id: 'consult', label: 'Consultation', onSelect },
];

describe('QuickFillRow', () => {
  it('labels the row "Quick fill" and names it as a group', () => {
    render(<QuickFillRow items={items()} testId="of" />);

    expect(screen.getByRole('group', { name: 'Quick fill' })).toBe(
      screen.getByTestId('of-quick-fill'),
    );
  });

  it('draws each preset as a dashed chip with the bolt icon', () => {
    render(<QuickFillRow items={items()} testId="of" />);

    const chip = screen.getByTestId('of-quick-fill-single');
    expect(chip).toHaveTextContent('Single session');
    expect(chip).toHaveClass('border-dashed', 'h-6', 'rounded-full');
    expect(chip).toHaveAttribute('data-slot', 'pill');
    expect(chip.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(chip).toHaveAttribute('title', 'One session');
  });

  it('takes the preset’s tone — its fill, with its ink for the text and the dashed edge', () => {
    render(<QuickFillRow items={items()} testId="of" />);

    expect(screen.getByTestId('of-quick-fill-single')).toHaveClass(
      'bg-tone-sage',
      'text-tone-sage-foreground',
      'border-current',
    );
    expect(screen.getByTestId('of-quick-fill-consult')).toHaveClass(
      'bg-muted',
      'text-foreground',
      'border-current',
    );
  });

  it('runs the preset on click', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<QuickFillRow items={items(onSelect)} testId="of" />);

    await user.click(screen.getByTestId('of-quick-fill-consult'));

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  // Bug 116: a long package name ran the chip off a phone screen. The chip is capped at the
  // row, the name truncates, and a detail ("0 of 8 used") stays whole after it.
  it('keeps a long chip inside the row: the label truncates, the detail stays whole', () => {
    const name = 'Full body laser hair reduction – 8 sessions with free touch-up';
    render(
      <QuickFillRow
        items={[{ id: 'pack', label: name, detail: '0 of 8 used', onSelect: vi.fn() }]}
        testId="tr"
      />,
    );

    const chip = screen.getByTestId('tr-quick-fill-pack');
    expect(chip).toHaveClass('max-w-full', 'min-w-0');
    const label = chip.querySelector('[data-slot="quick-fill-label"]');
    expect(label).toHaveTextContent(name);
    expect(label).toHaveClass('min-w-0', 'truncate');
    const detail = chip.querySelector('[data-slot="quick-fill-detail"]');
    expect(detail).toHaveTextContent('0 of 8 used');
    expect(detail).toHaveClass('flex-none');
    expect(chip.querySelector('svg')).toHaveClass('flex-none');
    // The full text stays reachable: the tooltip and the accessible name.
    expect(chip).toHaveAttribute('title', `${name} · 0 of 8 used`);
    expect(chip).toHaveAccessibleName(`${name} · 0 of 8 used`);
  });

  // Bug 116 in Arabic: an English name in a right-to-left chip lost its start. The name reads
  // in its own direction (dots at its own end), and a "Plan" / "Package" word stays whole.
  it('keeps the name’s start in either direction and its prefix whole', () => {
    const name = 'Full body laser hair reduction – 8 sessions with free touch-up';
    render(
      <QuickFillRow
        items={[
          { id: 'plan', prefix: 'الخطة', label: name, detail: '×2', onSelect: vi.fn() },
        ]}
        testId="rtl"
      />,
    );
    const chip = screen.getByTestId('rtl-quick-fill-plan');
    expect(chip.querySelector('[data-slot="quick-fill-label"]')).toHaveAttribute(
      'dir',
      'auto',
    );
    const prefix = chip.querySelector('[data-slot="quick-fill-prefix"]');
    expect(prefix).toHaveTextContent('الخطة ·');
    expect(prefix).toHaveClass('flex-none');
    expect(chip).toHaveAttribute('title', `الخطة · ${name} · ×2`);
    expect(chip).toHaveAccessibleName(`الخطة · ${name} · ×2`);
  });

  it('shows the full label as the tooltip when the preset has no description', () => {
    render(<QuickFillRow items={items()} testId="of" />);

    expect(screen.getByTestId('of-quick-fill-consult')).toHaveAttribute(
      'title',
      'Consultation',
    );
    expect(
      screen
        .getByTestId('of-quick-fill-consult')
        .querySelector('[data-slot="quick-fill-detail"]'),
    ).toBeNull();
  });

  it('renders nothing without presets', () => {
    const { container } = render(<QuickFillRow items={[]} testId="of" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<QuickFillRow items={items()} testId="of" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
