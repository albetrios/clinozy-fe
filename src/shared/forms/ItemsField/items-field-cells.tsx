import './items-field.css';

import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useId,
  useRef,
  useState,
} from 'react';
import { type FieldError, type FieldValues, useController } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { shownFigure } from '@/lib/number-marks.ts';
import {
  cellNumber,
  clampNumber,
  MONEY_SCALE,
  numberFromText,
  type QuantityText,
  readQuantityText,
  textFromNumber,
} from '@/lib/number-text.ts';
import { cn } from '@/lib/utils.ts';
import { REFUSED_NUMBER_ATTRIBUTE } from '@/shared/app/refused-number.ts';
import { takeTypedDigits } from '@/shared/app/typed-digits.ts';
import {
  Picker,
  type PickerOption,
  type PickerSingleProps,
} from '@/shared/components/Picker/index.ts';
import { Input } from '@/shared/components/ui/input.tsx';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/shared/components/ui/tooltip.tsx';
import { useNumberMarks } from '@/shared/hooks/useNumberMarks/index.ts';
import { useTypedNumber } from '@/shared/hooks/useTypedNumber/index.ts';
import { type AppIcon, Minus, Plus } from '@/shared/icons/index.ts';

import {
  ITEMS_FIELD_KEYS,
  ITEMS_FIELD_NS,
  ITEMS_QTY_MAX,
} from './items-field.constants.ts';
import type { ItemsCellBinding } from './items-field.types.ts';

/*
 * The cells of an items row (H:924, the prototype's `qty` · `input` · `pick`
 * kinds), each bound to one field of the row through `row.bind(key)`. A
 * field's message — a Zod issue, or a 422 mapped onto `items.<n>.<key>` by
 * `mapValidationErrors` — shows on its cell: a red edge, the tooltip from `md`
 * up and the spoken description. They render inside an `ItemsField`.
 */

/** A 32px cell input: `rounded-md`, 8px sides, 13px tabular figures. */
const CELL_INPUT_CLASS =
  'h-8 rounded-md px-2 text-body tabular-nums shadow-none md:text-body';

/** The stepper: one 32px box, its edge taking the focus ring for the input inside. */
const STEPPER_CLASS =
  'focus-within:border-ring focus-within:ring-ring/50 dark:bg-input/30 flex h-8 w-full min-w-0 items-center overflow-hidden rounded-md border focus-within:ring-[3px]';
const STEP_BUTTON_CLASS =
  'bg-canvas text-foreground-soft hover:bg-muted flex h-full w-6 shrink-0 items-center justify-center transition-colors disabled:pointer-events-none disabled:opacity-50';
const STEPPER_INPUT_CLASS =
  'text-body h-full w-full min-w-0 flex-1 bg-transparent px-0.5 text-center font-medium tabular-nums outline-none';

/**
 * A cell's message as the tooltip (H:3811 `badTip`): shown from `md` up, never
 * on a phone, where the red edge and the save's toast carry it — the screen's
 * own, or a refused number's (`refused-number.ts`). Always
 * mounted, so a message coming or going never remounts the control.
 */
function CellMessage({
  message,
  children,
}: {
  message?: string;
  children: ReactElement;
}) {
  return (
    <Tooltip open={message ? undefined : false}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      {message ? <TooltipContent>{message}</TooltipContent> : null}
    </Tooltip>
  );
}

/**
 * A cell's stored message — a save's "Enter the rate" (`setError`) or a 422
 * mapped onto the row — until that cell is edited: fixing the figure takes the
 * red edge away, and the next failed save sets, and shows, a fresh one.
 */
function useCellError(stored: FieldError | undefined) {
  const [edited, setEdited] = useState<FieldError | undefined>(undefined);
  return {
    message: stored && stored !== edited ? stored.message : undefined,
    /** The cell changed: its stored message no longer describes it. */
    edit: () => setEdited(stored),
  };
}

/** What marks a control its message describes. */
const messageProps = (message: string | undefined, id: string) =>
  message ? { 'aria-invalid': true, 'aria-describedby': id } : {};

/** The message, spoken with the control it describes (`aria-describedby`). */
function CellMessageText({
  id,
  message,
  alert = false,
}: {
  id: string;
  message?: string;
  /** Said at once: what was just typed is refused. */
  alert?: boolean;
}) {
  return message ? (
    <span id={id} role={alert ? 'alert' : undefined} className="sr-only">
      {message}
    </span>
  ) : null;
}

/** Props of {@link ItemsNumberInput}. */
export interface ItemsNumberInputProps {
  /** The value in the field's own unit: paise for money. */
  value: number;
  onValueChange: (value: number) => void;
  /** Accessible name: the column's header. */
  label: string;
  /** Rupees typed, paise stored: two decimals and the "₹ 0" placeholder. */
  money?: boolean;
  /** Digits a plain number takes after the point; 0 (whole numbers) by default. */
  decimals?: number;
  /** The largest value, in the field's own unit (Disc % 100); a larger figure is capped. */
  max?: number;
  /** Shown while empty: "0", or "₹ 0" for money. */
  placeholder?: string;
  /** The most digits before the point — a money figure's ten by default; one more is refused. */
  digits?: number;
  /** Numbers sit at the inline end by default. */
  align?: 'start' | 'end';
  /** The validation message: a red edge, the tooltip and the spoken description. */
  error?: string;
  readOnly?: boolean;
  /** The cell was left; `refused` when what is in it is no value, so nothing may save on it. */
  onBlur?: (refused: boolean) => void;
  ref?: Ref<HTMLInputElement>;
  testId?: string;
  /**
   * Classes for the input, over the 32px cell's — a host that sizes the cell to
   * its own row (the suggestions card's 112×30 price box, H:2809).
   */
  className?: string;
}

/**
 * A cell's half-typed text. In other marks the same text may be another figure, so a new format
 * locale ends it: the cell shows its value again.
 */
function useCellDraft() {
  const marks = useNumberMarks();
  const [draft, setDraft] = useState<{ text: string; marks: typeof marks } | null>(null);
  return {
    marks,
    draft: draft?.marks === marks ? draft.text : null,
    setDraft: (text: string | null) => setDraft(text === null ? null : { text, marks }),
  };
}

/** What an {@link ItemsNumberInput} shows and takes: the figure as typed, a sum, or a refusal. */
function useNumberCell({
  value,
  onValueChange,
  money,
  places,
  max,
  digits,
}: Pick<ItemsNumberInputProps, 'value' | 'onValueChange' | 'max' | 'digits'> & {
  money: boolean;
  places: number;
}) {
  const { marks, draft, setDraft } = useCellDraft();
  const scale = money ? MONEY_SCALE : 1;

  // A capped cell takes its maximum in place of a longer figure.
  const typing = useTypedNumber({
    value,
    restore: onValueChange,
    decimals: places,
    digits: max === undefined ? digits : Number.POSITIVE_INFINITY,
  });
  const written = (figure: number) =>
    shownFigure(textFromNumber(figure, scale, places), marks);
  const shown = typing.refused ?? draft ?? written(value);

  const change = (typed: string) => {
    const read = typing.read(typed, shown);
    setDraft(null);
    if (read.kind === 'refused') return;
    // A sum (feat-write-less) stays as typed, its result taken at every keystroke.
    const text = read.kind === 'sum' ? String(read.result) : read.text;
    const next = numberFromText(text, scale, money ? 0 : places);
    const over = max !== undefined && next > max;
    if (over && read.kind === 'figure') setDraft(written(max));
    else setDraft(read.typed ?? shownFigure(text, marks));
    onValueChange(over ? max : next);
  };

  return {
    shown,
    /** Why what was typed is refused, in words. */
    refusal: typing.message,
    /** The same for whatever saves, also while it is still being typed. */
    held: typing.reason,
    change,
    enter: () => typing.enter(value),
    leave: () => {
      setDraft(null);
      return typing.leave();
    },
  };
}

/**
 * A number cell that is not a form field of its own (H:3811, `input` with
 * `num`) — the invoice's Final, whose typing back-solves the discount. A
 * field uses {@link ItemsNumberCell}. Only digits (and, with `decimals`, one
 * point) are taken; what is typed stays as typed while focused ("12.",
 * "0.5"), and at rest the cell shows the value in the locale's own decimal
 * mark — empty for 0, under its placeholder. A figure it cannot hold — a part in a whole-number cell, more
 * digits than `digits` — stays in the cell with why, the value stays as it was,
 * and the drawer's save stops at the cell (`refused-number.ts`).
 */
export function ItemsNumberInput({
  value,
  onValueChange,
  label,
  money = false,
  decimals,
  max,
  placeholder,
  digits,
  align = 'end',
  error,
  readOnly,
  onBlur,
  ref,
  testId,
  className,
}: ItemsNumberInputProps) {
  const { t } = useTranslation(ITEMS_FIELD_NS);
  const errorId = useId();
  const places = decimals ?? (money ? 2 : 0);
  const cell = useNumberCell({ value, onValueChange, money, places, max, digits });
  const message = error ?? cell.refusal;

  return (
    <>
      <CellMessage message={message}>
        <Input
          ref={ref}
          type="text"
          {...(cell.held ? { [REFUSED_NUMBER_ATTRIBUTE]: cell.held } : {})}
          inputMode={places > 0 ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={cell.shown}
          placeholder={
            placeholder ?? (money ? t(ITEMS_FIELD_KEYS.moneyPlaceholder) : '0')
          }
          readOnly={readOnly}
          aria-label={label}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? errorId : undefined}
          data-testid={testId}
          onFocus={(event) => {
            event.currentTarget.select();
            cell.enter();
          }}
          onChange={(event) => cell.change(takeTypedDigits(event.currentTarget))}
          onBlur={() => {
            const refused = cell.leave();
            onBlur?.(refused);
          }}
          className={cn(CELL_INPUT_CLASS, align === 'end' && 'text-end', className)}
        />
      </CellMessage>
      <CellMessageText
        id={errorId}
        message={message}
        alert={cell.refusal !== undefined}
      />
    </>
  );
}

/** Props of {@link ItemsNumberCell}: a binding (`row.bind('rate')`) and the number's shape. */
export type ItemsNumberCellProps<TForm extends FieldValues> = ItemsCellBinding<TForm> &
  Omit<
    ItemsNumberInputProps,
    'value' | 'onValueChange' | 'onBlur' | 'ref' | 'label' | 'testId'
  > & {
    /** The user typed in the field — also when they typed the number that was there. */
    onTyped?: () => void;
  };

/**
 * A number field of a row (H:3811): Rate, Disc %, Amount, a batch's Qty. The
 * field holds a number in its own unit — paise with `money` — and empty is 0.
 */
export function ItemsNumberCell<TForm extends FieldValues>({
  control,
  name,
  label,
  testId,
  error,
  onTyped,
  ...shape
}: ItemsNumberCellProps<TForm>) {
  const {
    field: { ref, value, onChange, onBlur },
    fieldState,
  } = useController({ control, name });
  const stored = useCellError(fieldState.error);
  return (
    <ItemsNumberInput
      {...shape}
      ref={ref}
      label={label}
      testId={testId}
      value={cellNumber(value)}
      onValueChange={(next) => {
        stored.edit();
        onChange(next);
        onTyped?.();
      }}
      onBlur={onBlur}
      error={error ?? stored.message}
    />
  );
}

/** Props of {@link ItemsTextCell}. */
export interface ItemsTextCellProps<
  TForm extends FieldValues,
> extends ItemsCellBinding<TForm> {
  placeholder?: string;
  maxLength?: number;
  /** Text starts at the inline start by default. */
  align?: 'start' | 'end';
  /** The typed text in its own form once the cell is left ("06/2028" → "06/28"). */
  tidy?: (text: string) => string;
  /** A message of the screen's own, over the field's validation. */
  error?: string;
  readOnly?: boolean;
}

/** A text field of a row (H:3811 `input`): a batch number, an expiry "MM/YY". */
export function ItemsTextCell<TForm extends FieldValues>({
  control,
  name,
  label,
  testId,
  placeholder,
  maxLength,
  align = 'start',
  tidy,
  error,
  readOnly,
}: ItemsTextCellProps<TForm>) {
  const {
    field: { ref, value, onChange, onBlur },
    fieldState,
  } = useController({ control, name });
  const errorId = useId();
  const stored = useCellError(fieldState.error);
  const message = error ?? stored.message;
  return (
    <>
      <CellMessage message={message}>
        <Input
          ref={ref}
          name={name}
          type="text"
          autoComplete="off"
          value={typeof value === 'string' ? value : ''}
          placeholder={placeholder}
          maxLength={maxLength}
          readOnly={readOnly}
          aria-label={label}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? errorId : undefined}
          data-testid={testId}
          onChange={(event) => {
            stored.edit();
            onChange(event.target.value);
          }}
          onBlur={() => {
            const tidied = tidy?.(String(value ?? ''));
            if (tidied !== undefined && tidied !== value) onChange(tidied);
            onBlur();
          }}
          className={cn(CELL_INPUT_CLASS, align === 'end' && 'text-end')}
        />
      </CellMessage>
      <CellMessageText id={errorId} message={message} />
    </>
  );
}

/** Why a typed quantity that is not a figure is refused. */
const refusalKey: Record<Exclude<QuantityText['kind'], 'figure' | 'empty'>, string> = {
  fraction: ITEMS_FIELD_KEYS.qtyWhole,
  places: ITEMS_FIELD_KEYS.qtyPlaces,
  malformed: ITEMS_FIELD_KEYS.qtyNumber,
};

/**
 * What was typed in a quantity cell and cannot be its count, as typed, with why; `open` while it
 * is still being typed ("0" on the way to "0.75"), said once the cell is left.
 */
interface RefusedQuantity {
  typed: string;
  why: string;
  /** The count the form keeps meanwhile; the refusal lapses once the count moves on from it. */
  held: number;
  open: boolean;
}

/** Props of {@link ItemsQtyCell}. */
export interface ItemsQtyCellProps<
  TForm extends FieldValues,
> extends ItemsCellBinding<TForm> {
  /** 1 by default: "−" stops there, and an emptied count comes back to it. */
  min?: number;
  /** `ITEMS_QTY_MAX` (9,999) by default (H:3811); the invoice's 1–999 passes 999. */
  max?: number;
  /**
   * Digits the count keeps after the point — 0 (whole units) by default: a
   * clinic item bought by the part (0.75 of a bottle) passes 3.
   */
  decimals?: number;
  /** A message of the screen's own, over the field's validation. */
  error?: string;
  readOnly?: boolean;
  /**
   * On a touch screen (a coarse pointer) the box is 44px high and its buttons
   * 44px wide — for a row whose other controls are 44px there (the Rx line's
   * chips). Off by default: a table opts in once it is laid out for it.
   */
  largeOnTouch?: boolean;
}

/** "−" or "+" of a quantity cell; its keys are ↑ and ↓ in the cell, so it is no tab stop. */
function QtyStep({
  icon: Icon,
  label,
  disabled,
  onPress,
  testId,
}: {
  icon: AppIcon;
  label: string;
  disabled: boolean;
  onPress: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
      data-testid={testId}
      className={STEP_BUTTON_CLASS}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  );
}

/** What a quantity cell shows and takes: the count as typed, or as typed and refused. */
function useQtyCell({
  value,
  onChange,
  onEdit,
  min,
  max,
  decimals,
}: {
  value: number;
  onChange: (count: number) => void;
  /** Typed or stepped: a stored message no longer describes the cell. */
  onEdit: () => void;
  min: number;
  max: number;
  decimals: number;
}) {
  const { t } = useTranslation(ITEMS_FIELD_NS);
  const { marks, draft, setDraft } = useCellDraft();
  const [refusal, setRefusal] = useState<RefusedQuantity | null>(null);
  const entered = useRef<number | null>(null);
  const refused = refusal?.held === value ? refusal : null;

  const step = (next: number) => {
    onEdit();
    setDraft(null);
    setRefusal(null);
    onChange(clampNumber(Number(next.toFixed(decimals)), min, max));
  };

  const type = (typed: string) => {
    onEdit();
    const read = readQuantityText(typed, decimals, marks);
    setRefusal(null);
    setDraft(typed);
    if (read.kind === 'empty') {
      // An empty cell counts as the least at once: a save by keyboard never sees the old count.
      onChange(min);
    } else if (read.kind !== 'figure') {
      // While a group is still being typed the count stays; the rest takes it back to the start.
      const held = read.open ? value : (entered.current ?? value);
      const why = t(refusalKey[read.kind], { places: decimals });
      setRefusal({ typed, why, held, open: read.open });
      if (!read.open) onChange(held);
    } else if (read.value < min) {
      const why = t(ITEMS_FIELD_KEYS.qtyAtLeast, { min });
      setRefusal({ typed, why, held: value, open: true });
    } else {
      // A group once whole is written plain, as in a money box; a half-typed one stays as typed.
      if (!read.open) setDraft(shownFigure(read.text, marks));
      // A count above the maximum is capped as it is typed (H:3811).
      if (read.value > max) setDraft(shownFigure(String(max), marks));
      onChange(Math.min(read.value, max));
    }
  };

  /** ↑ / ↓ step the count by one unit. */
  const press = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    step(value + (event.key === 'ArrowUp' ? 1 : -1));
  };

  const enter = () => {
    // Back in a cell still refusing, the count from before it stands.
    if (refused) return;
    entered.current = value;
    setRefusal(null);
  };

  const leave = () => {
    if (refused?.open) {
      const held = entered.current ?? value;
      setRefusal({ ...refused, held, open: false });
      onChange(held);
    }
    setDraft(null);
  };

  return {
    shown: refused?.typed ?? draft ?? shownFigure(String(value), marks),
    /** Why the count is refused, once it is said. */
    refusal: refused?.open ? undefined : refused?.why,
    /** The same for whatever saves, also while it is still being typed. */
    held: refused?.why,
    step,
    type,
    press,
    enter,
    leave,
  };
}

/**
 * The quantity stepper of a row (H:924 `qty`): one 32px box of "−" · the
 * count · "+", the buttons on `canvas` — 44px on touch with `largeOnTouch`.
 * It is a spin button — ↑ / ↓ step it by one unit, typing replaces the count
 * (selected on focus), and a count left empty returns to `min` on blur — so
 * its two buttons stay out of the tab order. The typed text is read whole,
 * never cleaned up: a part where only whole units are taken ("1.5"), more
 * decimals than `decimals`, or anything that is not a figure stays in the cell
 * with why and leaves the count as it was, and the drawer's save stops at the
 * cell (`refused-number.ts`) — so does a figure below `min`.
 */
export function ItemsQtyCell<TForm extends FieldValues>({
  control,
  name,
  label,
  testId,
  min = 1,
  max = ITEMS_QTY_MAX,
  decimals = 0,
  error,
  readOnly = false,
  largeOnTouch = false,
}: ItemsQtyCellProps<TForm>) {
  const { t } = useTranslation(ITEMS_FIELD_NS);
  const {
    field: { ref, value: stored, onChange, onBlur },
    fieldState,
  } = useController({ control, name });
  const errorId = useId();
  const value = cellNumber(stored);
  const storedError = useCellError(fieldState.error);
  const cell = useQtyCell({
    value,
    onChange,
    onEdit: storedError.edit,
    min,
    max,
    decimals,
  });
  const message = error ?? cell.refusal ?? storedError.message;

  return (
    <>
      <div
        // 44px on touch when its row asks (`items-field.css`): box, buttons and marks.
        data-touch-size={largeOnTouch ? 'large' : undefined}
        className={cn('items-stepper', STEPPER_CLASS, message && 'border-destructive')}
      >
        <QtyStep
          icon={Minus}
          label={t(ITEMS_FIELD_KEYS.decrease)}
          disabled={readOnly || value <= min}
          onPress={() => cell.step(value - 1)}
          testId={`${testId}-decrease`}
        />
        <CellMessage message={message}>
          <input
            ref={ref}
            name={name}
            type="text"
            role="spinbutton"
            inputMode={decimals > 0 ? 'decimal' : 'numeric'}
            {...(cell.held ? { [REFUSED_NUMBER_ATTRIBUTE]: cell.held } : {})}
            autoComplete="off"
            value={cell.shown}
            readOnly={readOnly}
            aria-label={label}
            aria-valuenow={value}
            aria-valuemin={min}
            aria-valuemax={max}
            {...messageProps(message, errorId)}
            data-testid={testId}
            onFocus={(event) => {
              event.currentTarget.select();
              cell.enter();
            }}
            onChange={(event) => cell.type(takeTypedDigits(event.currentTarget))}
            onBlur={() => {
              cell.leave();
              onBlur();
            }}
            onKeyDown={readOnly ? undefined : cell.press}
            className={STEPPER_INPUT_CLASS}
          />
        </CellMessage>
        <QtyStep
          icon={Plus}
          label={t(ITEMS_FIELD_KEYS.increase)}
          disabled={readOnly || value >= max}
          onPress={() => cell.step(value + 1)}
          testId={`${testId}-increase`}
        />
      </div>
      <CellMessageText
        id={errorId}
        message={message}
        alert={cell.refusal !== undefined}
      />
    </>
  );
}

/** Props of {@link ItemsPickerCell}: a binding and the picker's options, static or remote. */
export type ItemsPickerCellProps<
  TForm extends FieldValues,
  TOption = unknown,
> = ItemsCellBinding<TForm> &
  Omit<
    PickerSingleProps<TOption>,
    | 'value'
    | 'onChange'
    | 'label'
    | 'size'
    | 'testId'
    | 'multiple'
    | 'invalid'
    | 'id'
    | 'aria-describedby'
    | 'className'
  > & {
    /** After a pick or a clear: the screen fills the row's other fields (name, rate, GST). */
    onPick?: (option: PickerOption<TOption> | null) => void;
    /** A message of the screen's own, over the field's validation. */
    error?: string;
  };

/**
 * The item picker of a row (H:924 `pick`): the one picker at 32px (`sm`) over
 * a field that holds the option's key — an offering, a medicine, a clinic
 * item, a payment mode. Static `options` are searched in place; `loadOptions`
 * pages a remote list. `onPick` hands the option back so the screen fills the
 * row with its form's `setValue`.
 */
export function ItemsPickerCell<TForm extends FieldValues, TOption = unknown>({
  control,
  name,
  label,
  testId,
  onPick,
  error,
  ...picker
}: ItemsPickerCellProps<TForm, TOption>) {
  const {
    field: { ref, value, onChange, onBlur },
    fieldState,
  } = useController({ control, name });
  const errorId = useId();
  const stored = useCellError(fieldState.error);
  const message = error ?? stored.message;
  // RHF focuses a field through its ref (a new row, the first error on submit):
  // point it at the picker's trigger.
  const registerFocus = (node: HTMLDivElement | null) => {
    ref(node ? { focus: () => node.querySelector('button')?.focus() } : null);
  };

  return (
    <>
      <CellMessage message={message}>
        <div ref={registerFocus} className="w-full min-w-0">
          <Picker<TOption>
            {...picker}
            size="sm"
            label={label}
            testId={testId}
            value={typeof value === 'string' ? value : null}
            invalid={Boolean(message)}
            aria-describedby={message ? errorId : undefined}
            onChange={(key, option) => {
              stored.edit();
              onChange(key);
              onBlur();
              onPick?.(option);
            }}
          />
        </div>
      </CellMessage>
      <CellMessageText id={errorId} message={message} />
    </>
  );
}

/** Props of {@link ItemsReadCell}. */
export interface ItemsReadCellProps {
  children: ReactNode;
  /** The row's own name or figure, in full weight; the rest are muted. */
  strong?: boolean;
  /**
   * Let the text take a second line instead of ending in "…" — for a narrow
   * column whose words are a figure and its translated label (a balance).
   * It breaks between words first, inside one only when no line holds it.
   */
  wrap?: boolean;
  className?: string;
}

/**
 * A read-only cell's text — a view's rows (a supplier's Account, a sale's
 * medicines, a received order's lines): 13px on one line with tabular
 * figures, the row's own name or figure in full weight, the rest muted.
 */
export function ItemsReadCell({
  children,
  strong = false,
  wrap = false,
  className,
}: ItemsReadCellProps) {
  return (
    <span
      className={cn(
        'text-body min-w-0 tabular-nums',
        wrap ? '[overflow-wrap:anywhere]' : 'truncate',
        strong ? 'text-foreground font-medium' : 'text-muted-foreground-strong',
        className,
      )}
    >
      {children}
    </span>
  );
}
