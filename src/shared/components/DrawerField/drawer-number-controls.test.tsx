import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import {
  DrawerNumberInput,
  DrawerQuickChips,
  DrawerStepper,
} from './drawer-number-controls.tsx';

function Money({ max }: { max?: number }) {
  const [value, setValue] = useState('');
  return (
    <>
      <label htmlFor="price">Price</label>
      <DrawerNumberInput
        id="price"
        value={value}
        onValueChange={setValue}
        prefix="₹"
        placeholder="0"
        max={max}
      />
    </>
  );
}

function Stepped({ onChange = vi.fn() }: { onChange?: (value: number) => void }) {
  const [value, setValue] = useState(1);
  return (
    <>
      <label htmlFor="sessions">Sessions</label>
      <DrawerStepper
        id="sessions"
        label="Sessions"
        value={value}
        onValueChange={(next) => {
          setValue(next);
          onChange(next);
        }}
        min={0}
        max={99}
        quick={[1, 4, 6].map((count) => ({ label: String(count), value: count }))}
        testId="sessions"
      />
    </>
  );
}

/** A money field with its form value shown, as a drawer reads it on save. */
function MoneyWithValue({ max }: { max?: number }) {
  const [value, setValue] = useState('');
  return (
    <>
      <label htmlFor="amount">Amount</label>
      <DrawerNumberInput
        id="amount"
        data-testid="amount"
        value={value}
        onValueChange={setValue}
        prefix="₹"
        max={max}
      />
      <output data-testid="amount-value">{value}</output>
    </>
  );
}

describe('DrawerNumberInput — sums (feat-write-less)', () => {
  it('shows the result while the sum is open and writes it in on leaving', async () => {
    const user = userEvent.setup();
    render(<MoneyWithValue />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '1500+300');
    expect(input).toHaveValue('1500+300');
    expect(screen.getByTestId('amount-sum')).toHaveTextContent('= 1,800');
    expect(screen.getByTestId('amount-value')).toHaveTextContent('1800');

    await user.tab();
    expect(input).toHaveValue('1800');
    expect(screen.queryByTestId('amount-sum')).toBeNull();
  });

  it('reads 1.5k, 2L and 3x500, and Enter writes the result in', async () => {
    const user = userEvent.setup();
    render(<MoneyWithValue />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '1.5k');
    expect(screen.getByTestId('amount-value')).toHaveTextContent('1500');
    await user.clear(input);
    await user.type(input, '2L');
    expect(screen.getByTestId('amount-value')).toHaveTextContent('200000');
    await user.clear(input);
    await user.type(input, '3x500{Enter}');
    expect(input).toHaveValue('1500');
  });

  it('takes no result from a sum that does not work out', async () => {
    const user = userEvent.setup();
    render(<MoneyWithValue />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '12+');
    expect(screen.queryByTestId('amount-sum')).toBeNull();
    expect(screen.getByTestId('amount-value')).toHaveTextContent('12');
    // Quiet while it is typed, but a save already stops at it.
    expect(input).not.toBeInvalid();
    expect(input).toHaveAttribute('data-refused-number', 'Enter a number');
    await user.type(input, '{Backspace}{Backspace}{Backspace}100-300');
    expect(screen.queryByTestId('amount-sum')).toBeNull();
    // Left as it is, it stays in sight and says why, and the form keeps no part of it as a sum.
    await user.tab();
    expect(input).toHaveValue('100-300');
    expect(input).toHaveAccessibleDescription('Enter a number');
  });

  it('caps a sum at the field’s maximum', async () => {
    const user = userEvent.setup();
    render(<MoneyWithValue max={1000} />);
    await user.type(screen.getByLabelText('Amount'), '800+800');
    expect(screen.getByTestId('amount-sum')).toHaveTextContent('= 1,000');
    expect(screen.getByTestId('amount-value')).toHaveTextContent('1000');
  });
});

describe('DrawerNumberInput (H:1592)', () => {
  it('takes digits and one point, behind its prefix tile', async () => {
    const user = userEvent.setup();
    const { container } = render(<Money />);
    const input = screen.getByLabelText('Price');
    expect(screen.getByText('₹')).toBeInTheDocument();
    await user.type(input, '1a5.00');
    expect(input).toHaveValue('15.00');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps every digit of a big amount (bug 5)', async () => {
    const user = userEvent.setup();
    render(<MoneyWithValue />);
    const input = screen.getByLabelText('Amount');
    for (const amount of ['100000.55', '11016.95', '9999999999.99']) {
      await user.clear(input);
      await user.type(input, amount);
      expect(input).toHaveValue(amount);
      expect(screen.getByTestId('amount-value')).toHaveTextContent(amount);
    }
  });

  it('refuses a figure that is too long in words, and never cuts it', async () => {
    const user = userEvent.setup();
    const { container } = render(<MoneyWithValue />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '12345678901');
    expect(input).toHaveValue('12345678901');
    expect(input).toHaveAccessibleDescription(
      'Too long · up to 10 digits before the point',
    );
    expect(input).toBeInvalid();
    expect(screen.getByTestId('amount-value')).toBeEmptyDOMElement();
    expect(await axe(container)).toHaveNoViolations();

    await user.tab();
    expect(input).toHaveValue('12345678901');
    await user.type(input, '{End}{Backspace}');
    expect(input).not.toBeInvalid();
    expect(screen.getByTestId('amount-value')).toHaveTextContent('1234567890');
  });

  it('reads "Rs. 1,500" pasted, and "Rs.500" typed key by key (bug 82)', async () => {
    const user = userEvent.setup();
    render(<MoneyWithValue />);
    const input = screen.getByLabelText('Amount');
    await user.click(input);
    await user.paste('Rs. 1,500');
    expect(input).toHaveValue('1500');
    await user.clear(input);
    await user.type(input, 'Rs.500');
    expect(input).toHaveValue('500');
    await user.clear(input);
    await user.type(input, '.5');
    expect(input).toHaveValue('.5');
  });

  it('caps a figure above its maximum', async () => {
    const user = userEvent.setup();
    render(<Money max={100} />);
    const input = screen.getByLabelText('Price');
    await user.type(input, '250');
    expect(input).toHaveValue('100');
  });

  it('shows a unit after the figure', () => {
    render(
      <DrawerNumberInput
        aria-label="GST rate"
        value="18"
        onValueChange={vi.fn()}
        suffix="%"
      />,
    );
    expect(screen.getByText('%')).toBeInTheDocument();
    expect(screen.getByLabelText('GST rate')).toHaveValue('18');
  });
});

describe('DrawerStepper (H:1593)', () => {
  it('steps between its bounds: "−" stops at the minimum', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(<Stepped onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Increase' }));
    expect(screen.getByRole('textbox', { name: 'Sessions' })).toHaveValue('2');
    await user.click(screen.getByRole('button', { name: 'Decrease' }));
    await user.click(screen.getByRole('button', { name: 'Decrease' }));
    expect(screen.getByRole('textbox', { name: 'Sessions' })).toHaveValue('0');
    expect(screen.getByRole('button', { name: 'Decrease' })).toBeDisabled();
    expect(onChange).toHaveBeenLastCalledWith(0);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('answers ↑ ↓ by one and Page Up / Page Down by ten, within its bounds (feat-write-less)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Stepped onChange={onChange} />);
    const box = screen.getByRole('textbox', { name: 'Sessions' });
    await user.click(box);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(box).toHaveValue('3');
    await user.keyboard('{ArrowDown}');
    expect(box).toHaveValue('2');
    await user.keyboard('{PageUp}');
    expect(box).toHaveValue('12');
    await user.keyboard('{PageDown}{PageDown}');
    expect(box).toHaveValue('0');
    for (let press = 0; press < 11; press += 1) await user.keyboard('{PageUp}');
    expect(box).toHaveValue('99');
    expect(onChange).toHaveBeenLastCalledWith(99);
  });

  it('names its buttons for the field when "Decrease" alone is too vague', () => {
    render(
      <DrawerStepper
        value={2}
        onValueChange={vi.fn()}
        aria-label="Reorder at"
        decreaseLabel="Decrease reorder level"
        increaseLabel="Increase reorder level"
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Decrease reorder level' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Increase reorder level' }),
    ).toBeInTheDocument();
  });

  it('takes a typed figure, capped, and reads an empty box as the minimum on blur', async () => {
    const user = userEvent.setup();
    render(<Stepped />);
    const input = screen.getByRole('textbox', { name: 'Sessions' });
    await user.clear(input);
    await user.type(input, '250');
    expect(input).toHaveValue('99');
    await user.clear(input);
    fireEvent.blur(input);
    expect(input).toHaveValue('0');
  });

  it('refuses a part of a whole in words, never reading 12.5 as 125 (bug 91)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Stepped onChange={onChange} />);
    const box = screen.getByRole('textbox', { name: 'Sessions' });
    await user.click(box);
    await user.keyboard('12.5');
    expect(box).toHaveValue('12.5');
    expect(box).toHaveAccessibleDescription('Enter a whole number');
    expect(onChange).not.toHaveBeenCalledWith(125);
    // The form holds what it had before the typing, and the box still says so after it is left.
    expect(onChange).toHaveBeenLastCalledWith(1);
    await user.tab();
    expect(box).toHaveValue('12.5');

    await user.click(screen.getByTestId('sessions-quick-1'));
    expect(box).toHaveValue('1');
    expect(box).not.toBeInvalid();
  });

  it('says a figure under its least once it is left, and saves nothing else', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function Minutes() {
      const [value, setValue] = useState(30);
      return (
        <DrawerStepper
          aria-label="Minutes"
          value={value}
          onValueChange={(next) => {
            setValue(next);
            onChange(next);
          }}
          min={5}
          max={480}
        />
      );
    }
    render(<Minutes />);
    const box = screen.getByRole('textbox', { name: 'Minutes' });
    await user.click(box);
    await user.keyboard('3');
    expect(box).toHaveValue('3');
    expect(box).not.toBeInvalid();
    expect(box).toHaveAttribute('data-refused-number', 'Enter at least 5');
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard('5');
    expect(box).not.toHaveAttribute('data-refused-number');
    expect(onChange).toHaveBeenLastCalledWith(35);

    await user.clear(box);
    await user.keyboard('3');
    await user.tab();
    expect(box).toHaveValue('3');
    expect(box).toHaveAccessibleDescription('Enter at least 5');
  });

  it('reads no sum: "10-5" is refused, not 105', async () => {
    const user = userEvent.setup();
    render(<Stepped />);
    const box = screen.getByRole('textbox', { name: 'Sessions' });
    await user.click(box);
    await user.paste('10-5');
    expect(box).toHaveAccessibleDescription('Enter a whole number');
  });

  it('takes a point where the server does: 2.5 and 12.5 percent (bug 91)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function Percent() {
      const [value, setValue] = useState(0);
      return (
        <DrawerStepper
          aria-label="Discount"
          value={value}
          onValueChange={(next) => {
            setValue(next);
            onChange(next);
          }}
          max={100}
          decimals={2}
        />
      );
    }
    render(<Percent />);
    const box = screen.getByRole('textbox', { name: 'Discount' });
    for (const [typed, value] of [
      ['2.5', 2.5],
      ['12.5', 12.5],
      ['12.55', 12.55],
    ] as const) {
      await user.clear(box);
      await user.type(box, typed);
      expect(box).toHaveValue(typed);
      expect(onChange).toHaveBeenLastCalledWith(value);
    }
    await user.click(screen.getByRole('button', { name: 'Increase' }));
    expect(onChange).toHaveBeenLastCalledWith(13.55);
  });

  it('offers quick picks, the current one pressed', async () => {
    const user = userEvent.setup();
    render(<Stepped />);
    expect(screen.getByTestId('sessions-quick-1')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByTestId('sessions-quick-6'));
    expect(screen.getByRole('textbox', { name: 'Sessions' })).toHaveValue('6');
    expect(screen.getByTestId('sessions-quick-6')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('DrawerQuickChips', () => {
  it('names its group and reports the picked value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DrawerQuickChips
        label="Validity"
        options={[
          { label: 'None', value: 0 },
          { label: '3 mo', value: 90 },
        ]}
        value={0}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('group', { name: 'Validity' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '3 mo' }));
    expect(onChange).toHaveBeenCalledWith(90);
  });

  it('edges the picked chip in stone’s edge and halo where the screen asks (the quick dates)', () => {
    render(
      <DrawerQuickChips
        label="Date & time"
        options={[
          { label: 'Today', value: 'today' },
          { label: 'Tomorrow', value: 'tomorrow' },
        ]}
        value="today"
        onChange={() => undefined}
        pickedEdge
        testId="quick"
      />,
    );
    expect(screen.getByTestId('quick-today')).toHaveClass(
      'bg-muted',
      'inset-ring-tone-stone-edge',
    );
    expect(screen.getByTestId('quick-today')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('quick-tomorrow')).not.toHaveClass(
      'inset-ring-tone-stone-edge',
    );
  });
});
