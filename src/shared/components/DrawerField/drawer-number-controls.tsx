import { type ComponentProps, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { shownFigure } from '@/lib/number-marks.ts';
import { clampNumber } from '@/lib/number-text.ts';
import { cn } from '@/lib/utils.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { REFUSED_NUMBER_ATTRIBUTE } from '@/shared/app/refused-number.ts';
import { takeTypedDigits } from '@/shared/app/typed-digits.ts';
import {
  RECORD_DRAWER_KEYS,
  RECORD_DRAWER_NS,
} from '@/shared/components/RecordDrawer/record-drawer.constants.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import { useNumberMarks } from '@/shared/hooks/useNumberMarks/index.ts';
import { useTypedNumber } from '@/shared/hooks/useTypedNumber/index.ts';
import { Minus, Plus } from '@/shared/icons/index.ts';

/**
 * The 36px box a number field draws (`_patterns.md:34`; H:1592–1593): 1px
 * edge, `rounded-lg`, the card fill; its edge takes the focus ring for the
 * input inside, and a disabled field fades to 50%.
 */
const NUMBER_BOX_CLASS =
  'focus-within:border-ring focus-within:ring-ring/50 bg-background flex h-9 w-full min-w-0 items-center overflow-hidden rounded-lg border transition-[color,box-shadow] focus-within:ring-[3px] has-[input:disabled]:opacity-50 aria-invalid:border-destructive';

/** The input inside a number box: 13.5px, tabular figures, no edge of its own. */
const NUMBER_INPUT_CLASS =
  'text-field h-full w-full min-w-0 flex-1 bg-transparent px-2.5 tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed';

/** Props of {@link DrawerNumberInput}. */
export interface DrawerNumberInputProps extends Omit<
  ComponentProps<'input'>,
  'value' | 'onChange' | 'type' | 'prefix' | 'maxLength'
> {
  /** The figure as typed ("1500", "12.5", ""): the form keeps it as text. */
  value: string;
  onValueChange: (text: string) => void;
  /** A tile before the figure, e.g. "₹". */
  prefix?: string;
  /** A unit after the figure, e.g. "%". */
  suffix?: string;
  /** Digits allowed after one point (2 by default; 0 takes whole numbers only). */
  decimals?: number;
  /** A larger figure typed is capped to this (H:3811). */
  max?: number;
  /** The most digits before the point — a money figure's ten by default; one more is refused. */
  digits?: number;
  /** The input's own classes — its type size, weight and alignment (Day close's ₹ figures). */
  inputClassName?: string;
}

/** A figure as text, capped at `max` when there is one. */
function cappedText(text: string, max: number | undefined): string {
  return max !== undefined && Number.parseFloat(text) > max ? String(max) : text;
}

/** Why a number box refused what was typed, under the box — a wrapping row gives it a line. */
function RefusedNumber({ id, message }: { id: string; message: string | undefined }) {
  return message ? (
    <span id={id} role="alert" className="text-destructive w-full text-xs">
      {message}
    </span>
  ) : null;
}

/** What a control says of its refusal: `message` under the box, `reason` for whatever saves. */
interface Refusal {
  message: string | undefined;
  reason: string | undefined;
}

/** What marks an input whose figure is refused: for assistive tech, and for whatever saves. */
const refusedInputProps = (
  id: string,
  { message, reason }: Refusal,
  describedBy: string | undefined,
) => ({
  ...(reason ? { [REFUSED_NUMBER_ATTRIBUTE]: reason } : {}),
  ...(message
    ? {
        'aria-invalid': true,
        'aria-describedby': describedBy ? `${id} ${describedBy}` : id,
      }
    : {}),
});

/**
 * What is typed in a number field: the figure, held whole or refused in words
 * ({@link useTypedNumber}), or a sum (feat-write-less, D9) — the box keeps what was typed while a
 * sum is open, the form takes its result at every keystroke, and leaving the field (or Enter)
 * closes it, so the box shows the result the form already holds. A figure a group may still be
 * coming to (German "1.25") stays as typed the same way; at rest the box writes the form's figure
 * with the locale's decimal mark, which reads back as the same figure.
 */
function useTypedSum({
  value,
  decimals,
  max,
  digits,
  onValueChange,
}: {
  /** The form's value now. */
  value: string;
  decimals: number;
  max: number | undefined;
  digits: number | undefined;
  onValueChange: (text: string) => void;
}) {
  // A capped field takes its maximum in place of a longer figure.
  const figure = useTypedNumber({
    value,
    restore: onValueChange,
    decimals,
    digits: max === undefined ? digits : Number.POSITIVE_INFINITY,
  });
  const marks = useNumberMarks();
  const [draft, setDraft] = useState<{
    typed: string;
    /** The form's text for it: once that is another, the draft is over. */
    held: string;
    sum: boolean;
    /** In other marks the same text may be another figure: a new locale ends the draft too. */
    marks: typeof marks;
  } | null>(null);
  const open =
    draft?.marks === marks && (draft.sum || draft.held === value) ? draft : null;
  const typed = figure.refused ?? open?.typed ?? null;
  const shown = typed ?? shownFigure(value, marks);
  const type = (raw: string) => {
    const read = figure.read(raw, shown);
    setDraft(null);
    if (read.kind === 'refused') return;
    const given = read.kind === 'sum' ? String(read.result) : read.text;
    const held = cappedText(given, max);
    if (read.typed !== undefined && (read.kind === 'sum' || held === given))
      setDraft({ typed: read.typed, held, sum: read.kind === 'sum', marks });
    onValueChange(held);
  };
  const close = () => setDraft(null);
  const result = open?.sum ? Number(open.held) : null;
  return {
    /** The box's own text over the form's value: a refused figure, or what is still open. */
    typed,
    shown,
    result,
    refusal: { message: figure.message, reason: figure.reason },
    type,
    close,
    enter: () => figure.enter(value),
    leave: () => {
      figure.leave();
      close();
    },
  };
}

/**
 * A drawer's number field (`_patterns.md:34`; H:1592): a 36px box with an
 * optional prefix tile ("₹", `muted`) and unit ("%"), taking digits — any
 * script's — and one point only and selecting its figure on focus. The value
 * stays text, plain digits with "." before their part whatever the locale, so
 * "12." can be typed; the form reads it on save. The box itself is read and
 * written in the marks of the person's format locale (`number-marks.ts`).
 *
 * It also does sums (feat-write-less-2026-10-14-oixr): `1500+300`, `3x500`, `4500/3`, `1.5k`,
 * `2L` — the result shows at the box's end ("= 1,800") while the sum is open, the form holds it
 * already, and leaving the field or Enter writes it into the box.
 *
 * What it cannot hold — a part where only whole numbers are taken, more digits than `digits`, a sum
 * that does not work out (`12+`, below zero), no figure at all — stays in the box with why, the form
 * keeps the value from before, and the drawer's save stops at the box (`refused-number.ts`). Nothing
 * typed is ever cut or merged in silence.
 */
export function DrawerNumberInput({
  value,
  onValueChange,
  prefix,
  suffix,
  decimals = 2,
  max,
  className,
  inputClassName,
  onFocus,
  onBlur,
  onKeyDown,
  digits,
  ...props
}: DrawerNumberInputProps) {
  const { formatNumber } = useLocaleFormat();
  const refusalId = useId();
  const sum = useTypedSum({ value, decimals, max, digits, onValueChange });
  const testId = (props as { 'data-testid'?: string })['data-testid'];
  return (
    <>
      <div
        data-slot="number-field"
        aria-invalid={sum.refusal.message ? true : props['aria-invalid']}
        className={cn(NUMBER_BOX_CLASS, className)}
      >
        {prefix ? (
          <span
            aria-hidden="true"
            className="bg-muted text-muted-foreground-strong text-body flex h-full flex-none items-center border-e px-2.5"
          >
            {prefix}
          </span>
        ) : null}
        <input
          {...props}
          {...refusedInputProps(refusalId, sum.refusal, props['aria-describedby'])}
          type="text"
          inputMode={decimals > 0 ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={sum.shown}
          onChange={(event) => sum.type(takeTypedDigits(event.currentTarget))}
          onFocus={(event) => {
            event.currentTarget.select();
            sum.enter();
            onFocus?.(event);
          }}
          onBlur={(event) => {
            sum.leave();
            onBlur?.(event);
          }}
          onKeyDown={(event) => {
            // Enter writes an open sum's result into the box before anything else reads it.
            if (event.key === 'Enter' && sum.typed !== null) sum.close();
            onKeyDown?.(event);
          }}
          className={cn(NUMBER_INPUT_CLASS, inputClassName)}
        />
        {sum.result !== null ? (
          <output
            data-testid={testId ? `${testId}-sum` : undefined}
            className="text-detail text-muted-foreground flex-none pe-2.5 whitespace-nowrap tabular-nums"
          >
            = {formatNumber(sum.result, { maximumFractionDigits: decimals })}
          </output>
        ) : null}
        {suffix ? (
          <span
            aria-hidden="true"
            className="text-detail text-muted-foreground flex-none pe-2.5"
          >
            {suffix}
          </span>
        ) : null}
      </div>
      <RefusedNumber id={refusalId} message={sum.refusal.message} />
    </>
  );
}

/** One quick pick under a field: its label and the value it sets (a number, or a preset's id). */
export interface DrawerQuickOption<T extends string | number = number> {
  label: string;
  value: T;
}

/**
 * The quick picks under a field (H:1602) — a stepper's figures, the
 * follow-up's presets, the booking's "Today · Tomorrow · Next week": 24px
 * outline pills, 12px/500, the one matching the value on `muted` — with
 * stone's picked edge and halo too where the screen marks it (`pickedEdge`,
 * H:6005; the ink edge became stone's in change-shell-polish-and-sign-in, D7).
 */
export function DrawerQuickChips<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
  pickedEdge = false,
  testId,
}: {
  /** The group's accessible name — the field's label. */
  label: string;
  options: readonly DrawerQuickOption<T>[];
  /** The value the picks match against; `null` matches none. */
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Edge the picked chip (stone's edge and halo — the appointment form's quick dates). */
  pickedEdge?: boolean;
  /** Base test id; each chip is `<testId>-<value>`. */
  testId?: string;
}) {
  return (
    <fieldset
      aria-label={label}
      className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={disabled}
          data-testid={testId ? `${testId}-${option.value}` : undefined}
          onClick={() => onChange(option.value)}
          data-slot="pill"
          className={cn(
            'text-foreground hover:bg-muted h-6 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors disabled:pointer-events-none disabled:opacity-50',
            option.value === value
              ? cn('bg-muted', pickedEdge && TONE_CLASSES.stone.selected)
              : 'bg-background',
          )}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

/** The stepper's "−" / "+" buttons: 36px, the canvas fill, a hairline toward the figure. */
const STEP_BUTTON_CLASS =
  'bg-canvas text-foreground-soft hover:bg-muted flex h-full w-9 flex-none items-center justify-center transition-colors disabled:pointer-events-none disabled:opacity-50';

/** Props of {@link DrawerStepper}. */
export interface DrawerStepperProps extends Omit<
  ComponentProps<'input'>,
  'value' | 'onChange' | 'type' | 'min' | 'max'
> {
  /** The number shown. */
  value: number;
  onValueChange: (value: number) => void;
  /** Lowest value — "−" stops there (0 by default). */
  min?: number;
  /** Highest value — "+" stops there and a larger figure typed is capped. */
  max?: number;
  /** Digits a typed figure keeps after the point; 0 (whole numbers, a point refused) by default. */
  decimals?: number;
  /** The unit after the figure, e.g. "min", "days", "%". */
  suffix?: string;
  /** Quick picks under the box. */
  quick?: readonly DrawerQuickOption[];
  /** The field's name, for the quick picks' group. */
  label?: string;
  /** The "−" button's name, when "Decrease" alone is too vague ("Decrease reorder level"). */
  decreaseLabel?: string;
  /** The "+" button's name ("Increase reorder level"). */
  increaseLabel?: string;
  /** Base test id: the input, `-decrease`, `-increase` and `-quick-<value>`. */
  testId?: string;
}

/** The most places a stored figure has (a stock level's three). */
const STORED_DECIMALS = 3;

/** How far each key moves a stepper (feat-write-less): ↑ ↓ one, Page Up / Page Down ten. */
const STEPPER_KEY_STEPS: Readonly<Record<string, number>> = {
  ArrowUp: 1,
  ArrowDown: -1,
  PageUp: 10,
  PageDown: -10,
};

/**
 * A stepper's figure: what the box shows, what was refused, and the two ways it changes — typed
 * (held whole or refused in words, {@link useTypedNumber}) and picked (a step, a quick pick).
 */
function useStepperFigure({
  value,
  onValueChange,
  min,
  max,
  decimals,
}: Required<
  Pick<DrawerStepperProps, 'value' | 'onValueChange' | 'min' | 'max' | 'decimals'>
>) {
  const marks = useNumberMarks();
  const [draft, setDraft] = useState<{ text: string; marks: typeof marks } | null>(null);
  const typed = useTypedNumber({
    value,
    restore: onValueChange,
    decimals,
    digits: Number.POSITIVE_INFINITY,
    min,
  });
  // In other marks the same text may be another figure: a new locale ends a draft.
  const open = draft?.marks === marks ? draft.text : null;
  const shown = typed.refused ?? open ?? shownFigure(String(value), marks);
  const set = (next: number) => onValueChange(clampNumber(next, min, max));
  /** A step or a quick pick: the figure is a good one again, whatever was typed. */
  const pick = (next: number) => {
    typed.accept();
    setDraft(null);
    // A stored fraction keeps its places, without a float's tail (12.1 + 1).
    set(Number(next.toFixed(Math.max(decimals, STORED_DECIMALS))));
  };
  const type = (raw: string) => {
    const read = typed.read(raw, shown);
    setDraft(null);
    if (read.kind === 'figure') {
      // A figure above the maximum is capped as it is typed (H:3811).
      const over = Number(read.text) > max;
      const text = over ? String(max) : read.text;
      const written = (over ? undefined : read.typed) ?? shownFigure(text, marks);
      setDraft({ text: written, marks });
      // An empty box counts as the least at once: a save by keyboard never sees the old figure.
      if (text === '' || text === '.') set(min);
      else if (Number(text) >= min) set(Number(text));
      // "3" on the way to "30" where the least is 5: said once the box is left.
      else typed.refuse(written, 'least', true);
    } else if (read.kind === 'sum') {
      // A stepper does no sums: "10-5" is refused, not read as 105.
      typed.refuse(read.typed, decimals > 0 ? 'number' : 'whole');
    }
  };
  return {
    shown,
    /** The value the quick picks match; none while a figure is refused. */
    matched: typed.refused === null ? value : null,
    refusal: { message: typed.message, reason: typed.reason },
    type,
    pick,
    enter: () => typed.enter(value),
    leave: () => {
      typed.leave();
      setDraft(null);
    },
  };
}

/** A stepper's quick picks under its box — none without any. */
function StepperQuickPicks({
  quick,
  label = '',
  value,
  onPick,
  disabled,
  testId,
}: Pick<DrawerStepperProps, 'quick' | 'label' | 'disabled' | 'testId'> & {
  value: number | null;
  onPick: (value: number) => void;
}) {
  if (!quick || quick.length === 0) return null;
  return (
    <DrawerQuickChips
      label={label}
      options={quick}
      value={value}
      onChange={onPick}
      disabled={disabled}
      testId={testId ? `${testId}-quick` : undefined}
    />
  );
}

/**
 * A drawer's stepper (H:1593, H:1602): "−" · the figure (13.5px/500, centred,
 * typed or stepped) and its unit · "+", 36px, then optional quick picks. The
 * figure is a whole number between `min` and `max` — or takes `decimals`, where
 * the server does (a discount's percent); a point typed in a whole one is
 * refused in words and holds the drawer's save, and so is a figure under `min`.
 * An empty box reads as `min`. ↑ / ↓ step it by one and Page Up / Page Down by ten
 * (feat-write-less-2026-10-14-oixr), within the same limits.
 */
export function DrawerStepper({
  value,
  onValueChange,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  decimals = 0,
  suffix,
  quick,
  label,
  decreaseLabel,
  increaseLabel,
  disabled,
  testId,
  className,
  onFocus,
  onBlur,
  ...props
}: DrawerStepperProps) {
  const { t } = useTranslation(RECORD_DRAWER_NS);
  const refusalId = useId();
  const figure = useStepperFigure({ value, onValueChange, min, max, decimals });
  const decrease = decreaseLabel ?? t(RECORD_DRAWER_KEYS.stepper.decrease);
  const increase = increaseLabel ?? t(RECORD_DRAWER_KEYS.stepper.increase);

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div
        data-slot="stepper"
        aria-invalid={figure.refusal.message ? true : undefined}
        className={cn(NUMBER_BOX_CLASS, className)}
      >
        <button
          type="button"
          aria-label={decrease}
          title={t(RECORD_DRAWER_KEYS.stepper.decrease)}
          disabled={disabled || value <= min}
          data-testid={testId ? `${testId}-decrease` : undefined}
          onClick={() => figure.pick(value - 1)}
          className={cn(STEP_BUTTON_CLASS, 'border-e')}
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <input
          {...props}
          {...refusedInputProps(refusalId, figure.refusal, props['aria-describedby'])}
          type="text"
          inputMode={decimals > 0 ? 'decimal' : 'numeric'}
          autoComplete="off"
          disabled={disabled}
          data-testid={testId}
          value={figure.shown}
          onFocus={(event) => {
            event.currentTarget.select();
            figure.enter();
            onFocus?.(event);
          }}
          onChange={(event) => figure.type(takeTypedDigits(event.currentTarget))}
          onBlur={(event) => {
            figure.leave();
            onBlur?.(event);
          }}
          onKeyDown={(event) => {
            const step = STEPPER_KEY_STEPS[event.key];
            if (step === undefined || event.altKey || event.metaKey || event.ctrlKey)
              return;
            event.preventDefault();
            figure.pick(value + step);
          }}
          // The figure is centred, so it needs no side padding — a phone's third
          // (≈94px at 375) still shows two digits between "−" and "+".
          className={cn(NUMBER_INPUT_CLASS, 'px-1 text-center font-medium')}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="text-detail text-muted-foreground flex-none pe-2.5"
          >
            {suffix}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={increase}
          title={t(RECORD_DRAWER_KEYS.stepper.increase)}
          disabled={disabled || value >= max}
          data-testid={testId ? `${testId}-increase` : undefined}
          onClick={() => figure.pick(value + 1)}
          className={cn(STEP_BUTTON_CLASS, 'border-s')}
        >
          <Plus aria-hidden="true" className="size-4" />
        </button>
      </div>
      <RefusedNumber id={refusalId} message={figure.refusal.message} />
      <StepperQuickPicks
        quick={quick}
        label={label}
        value={figure.matched}
        onPick={figure.pick}
        disabled={disabled}
        testId={testId}
      />
    </div>
  );
}
