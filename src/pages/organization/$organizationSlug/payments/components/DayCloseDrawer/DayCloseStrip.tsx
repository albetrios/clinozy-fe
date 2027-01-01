import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

/**
 * A Day close strip (`payments.md:73–80`; H:5110): cells of 150px and up that
 * fill the row (`auto-fit`) on 1px dividers, `rounded-xl`; below `md` two
 * equal columns — an odd last cell spans the row (H:156–157) through its own
 * `max-md:col-span-full`.
 */
export function DayCloseStrip({
  children,
  testId,
  className,
}: {
  children: ReactNode;
  testId: string;
  className?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        'bg-border grid grid-cols-2 gap-px overflow-hidden rounded-xl border md:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** One strip cell: the 11px uppercase label over its content, padded 10px 12px. */
export function StripCell({
  label,
  children,
  testId,
  className,
}: {
  label: string;
  children: ReactNode;
  testId: string;
  className?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cn('bg-background flex min-w-0 flex-col gap-1 px-3 py-2.5', className)}
    >
      <span className="text-micro text-muted-foreground font-semibold tracking-[0.05em] uppercase">
        {label}
      </span>
      {children}
    </div>
  );
}

/** A cell's 16px/600 figure. */
export function StripFigure({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('text-base leading-tight font-semibold tabular-nums', className)}>
      {children}
    </span>
  );
}

/**
 * Puts `figure` — an amount inside the translated line, wherever the locale placed it — in its own
 * no-wrap span, so the words around it may wrap but the amount never splits ("₹1,27,122.6 / 5").
 */
function withWholeFigure(children: ReactNode, figure: string | undefined): ReactNode {
  if (!figure || typeof children !== 'string') return children;
  const at = children.indexOf(figure);
  if (at < 0) return children;
  return (
    <>
      {children.slice(0, at)}
      {/* One box: it moves to a line of its own whole, and breaks only when no line can hold it
          (200% text on a 360px phone) — never past the cell's edge. */}
      <span className="inline-block max-w-full [overflow-wrap:anywhere]">{figure}</span>
      {children.slice(at + figure.length)}
    </>
  );
}

/**
 * A cell's 11.5px sub line. It wraps at every width — the cell's own width decides, so a wide
 * desktop cell still shows one line, while a half-phone cell or the narrow side sheet (768–880px)
 * wraps instead of cutting "Expected in drawer ₹1,27,122.65". A word wider than the cell breaks
 * (`break-words`); the `figure`, when given, moves whole to its own line and breaks only when no
 * line can hold it.
 */
export function StripSub({
  children,
  figure,
  className,
}: {
  children: ReactNode;
  /** The amount in `children` to keep on one line, e.g. the formatted "₹1,27,122.65". */
  figure?: string;
  className?: string;
}) {
  return (
    <span className={cn('text-caption text-muted-foreground break-words', className)}>
      {withWholeFigure(children, figure)}
    </span>
  );
}
