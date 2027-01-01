import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';
import type { Tone } from '@/shared/api/app/app-schema.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { type AppIcon, SquareCheck } from '@/shared/icons/index.ts';

/** One chip of a {@link DrawerChips} group. */
export interface DrawerChipOption<T extends string> {
  value: T;
  label: string;
  /** The chip's tone; an untoned chip sits on `muted` in the text ink. */
  tone?: Tone;
  /** A 13px glyph before the label (the lead sources, H:1770). */
  icon?: AppIcon;
  /** The chip's hint on hover — "20 minutes", "First visit or doctor review" (the design's `title`). */
  hint?: string;
  /**
   * A short part after the label that is never cut — "0 of 8 used". The label
   * truncates first, so on a phone the chip still says what it counts.
   */
  detail?: string;
}

/**
 * How the chips look: `tone` — the drawers' 24px pills, each in its tone
 * (H:905); `outline` — 24px pills with a dashed edge, picked on `muted` with a
 * solid one (the contact preferences, H:1982); `button` — 32px buttons, plain
 * until picked, then in the tone with its edge (the default channel, H:1975).
 */
export type DrawerChipsVariant = 'tone' | 'outline' | 'button';

interface DrawerChipsBaseProps<T extends string> {
  /** The group's accessible name — the field's label (or name it with `labelledBy`). */
  label?: string;
  /**
   * The id of a visible heading that names the group in place of `label` —
   * a Filters section's label over its chips.
   */
  labelledBy?: string;
  options: readonly DrawerChipOption<T>[];
  variant?: DrawerChipsVariant;
  /** A control that flows on after the chips, in the same wrapping row ("+ Custom"). */
  trailing?: ReactNode;
  disabled?: boolean;
  /** The id of a line under the row that describes it. */
  describedBy?: string;
  /** Base test id; each chip is `<testId>-<value>`. */
  testId?: string;
  className?: string;
}

/** Props of a one-pick {@link DrawerChips} group (Gender, Status). */
export interface DrawerChipsSingleProps<
  T extends string,
> extends DrawerChipsBaseProps<T> {
  multiple?: false;
  value: T | null;
  onChange: (value: T | null) => void;
  /** Tapping the picked chip clears the field (Conversion, Referrer type). */
  clearable?: boolean;
}

/** Props of a pick-any {@link DrawerChips} group (Patient type, Consent). */
export interface DrawerChipsMultipleProps<
  T extends string,
> extends DrawerChipsBaseProps<T> {
  multiple: true;
  value: readonly T[];
  /**
   * The picks in the options' order, whatever order they were tapped in — or,
   * `ordered`, in the order they were picked (a new pick goes last).
   */
  onChange: (value: T[]) => void;
  /**
   * Keep the picks in pick order: the first one picked leads (the user
   * drawer's Roles, whose first pick is the main role).
   */
  ordered?: boolean;
}

/** Props of {@link DrawerChips}. */
export type DrawerChipsProps<T extends string> =
  DrawerChipsSingleProps<T> | DrawerChipsMultipleProps<T>;

/**
 * 24px, 10px sides, 12px/500, a 1px edge in the chip's own fill (H:905): picked
 * draws a 1.5px edge in the chip's own hue with a soft halo, hover the edge only.
 * Each chip carries `data-slot="pill"`: the Sharp shape squares it, and the
 * focus personality draws its keyboard ring.
 */
const CHIP_CLASS =
  'inline-flex h-6 max-w-full min-w-0 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs leading-none font-medium whitespace-nowrap tabular-nums transition-[color,box-shadow] duration-150 disabled:pointer-events-none disabled:opacity-50';

/** `button`: 32px, `rounded-lg`, 11px sides, 13px/500 (H:1975). */
const BUTTON_CLASS =
  'inline-flex h-8 max-w-full min-w-0 shrink-0 items-center gap-1.5 rounded-lg border px-2.75 text-body font-medium whitespace-nowrap transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50';

/**
 * A chip's colours for its variant, picked or not. Picked is the tone's own
 * edge and halo (`TONE_CLASSES.selected`), never its ink — an untoned chip
 * ("Any") takes stone's — and hover previews the edge (iteration
 * change-shell-polish-and-sign-in, D7).
 */
function chipColours(
  variant: DrawerChipsVariant,
  tone: Tone | undefined,
  picked: boolean,
) {
  const paint = TONE_CLASSES[tone ?? 'stone'];
  if (variant === 'outline') {
    return picked
      ? cn('bg-muted text-foreground border-transparent', paint.selected)
      : 'bg-card text-foreground border-dashed border-border-strong hover:bg-muted';
  }
  if (variant === 'button') {
    if (!picked) return 'bg-card text-foreground border-border hover:bg-muted';
    return cn(
      tone ? paint.surface : 'bg-muted text-foreground',
      'border-transparent',
      paint.selected,
    );
  }
  return cn(
    tone ? paint.surface : 'bg-muted text-foreground',
    'border-transparent',
    picked ? paint.selected : paint.selectedHover,
  );
}

/**
 * The next value of a pick-any group: `value` toggled, in the options' order —
 * or in pick order when `ordered` (a new pick goes last).
 */
function toggledPicks<T extends string>(
  options: readonly DrawerChipOption<T>[],
  picks: readonly T[],
  value: T,
  ordered = false,
): T[] {
  if (ordered) {
    return picks.includes(value)
      ? picks.filter((pick) => pick !== value)
      : [...picks, value];
  }
  const next = new Set(picks);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return options.map((option) => option.value).filter((option) => next.has(option));
}

/**
 * The app's one toggle chip (L-62) — a drawer's chip field (the design's
 * `chips` kind, H:905), the Filters' sections and the Appearance choices: a
 * wrapping row of toggle chips in each value's tone (untoned on `muted`), one
 * pick or any number. A picked chip of a pick-any group carries a 12px boxed
 * check; a clearable one-pick group lets the picked chip be tapped off. Each
 * chip is a button with `aria-pressed`, the row a group named by the field's
 * label (or the visible heading `labelledBy` points at).
 */
export function DrawerChips<T extends string>(props: DrawerChipsProps<T>) {
  const {
    label,
    labelledBy,
    options,
    variant = 'tone',
    trailing,
    disabled,
    describedBy,
    testId,
    className,
  } = props;

  const isPicked = (value: T) =>
    props.multiple ? props.value.includes(value) : props.value === value;

  const toggle = (value: T) => {
    if (props.multiple) {
      props.onChange(toggledPicks(options, props.value, value, props.ordered));
      return;
    }
    if (props.value !== value) props.onChange(value);
    else if (props.clearable) props.onChange(null);
  };

  return (
    <fieldset
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      data-testid={testId}
      className={cn(
        'm-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0',
        className,
      )}
    >
      {options.map((option) => {
        const picked = isPicked(option.value);
        return (
          <button
            key={option.value}
            type="button"
            // A 32px button is not a pill: the Sharp shape leaves its corners be.
            data-slot={variant === 'button' ? 'button' : 'pill'}
            aria-pressed={picked}
            disabled={disabled}
            data-tone={option.tone}
            title={
              option.hint ??
              (option.detail ? `${option.label} · ${option.detail}` : undefined)
            }
            data-testid={testId ? `${testId}-${option.value}` : undefined}
            onClick={() => toggle(option.value)}
            className={cn(
              variant === 'button' ? BUTTON_CLASS : CHIP_CLASS,
              chipColours(variant, option.tone, picked),
            )}
          >
            {picked && props.multiple && variant === 'tone' ? (
              // The design's `check` draws a box around the tick (H:3023, H:3784).
              <SquareCheck aria-hidden="true" className="size-3 shrink-0" />
            ) : null}
            {option.icon ? (
              <option.icon aria-hidden="true" className="size-3.25 shrink-0" />
            ) : null}
            <span dir="auto" className="min-w-0 truncate">
              {option.label}
            </span>
            {/* The space only joins the two parts in the chip's name; flex draws the gap. */}
            {option.detail ? ' ' : null}
            {option.detail ? (
              <span data-slot="chip-detail" className="flex-none">
                · {option.detail}
              </span>
            ) : null}
          </button>
        );
      })}
      {trailing}
    </fieldset>
  );
}
