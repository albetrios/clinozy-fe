import './print-template.css';

import { type CSSProperties, type ReactNode, useId } from 'react';

import { localeDirection } from '@/lib/i18n/locales.ts';
import { cn } from '@/lib/utils.ts';
import type { Branch, Organization } from '@/shared/api/app/app-schema.ts';
import { formatAppPhone } from '@/shared/app/app-phone.ts';

import type { PrintColumnPlan } from './print-columns.ts';
import { usePrintTranslation } from './print-format.ts';
import {
  PRINT_LANGUAGE,
  PRINT_TEMPLATE_KEYS,
  PRINT_TEMPLATE_TEST_IDS,
  runningName,
} from './print-template.constants.ts';

/**
 * The shared A4 sheet the print templates are built on (KICKOFF §3.5; H:434–514):
 * 210 × 297mm, Arial 3.25mm, a content box that leaves the top band and the
 * inline start blank for the clinic's printed letterhead, titled boxes and the
 * footer with the clinic's identity. Physical units throughout — paper does not
 * follow the Density axis. The sheet keeps the light tokens in print (the
 * preset's dark block is screen-only, KICKOFF §3.1).
 */

/** Which sheet — each leaves its own letterhead space. */
export type PrintSheetKind = 'invoice' | 'prescription' | 'purchaseOrder';

/**
 * Where a sheet's content sits on the paper, in millimetres: `top` is the letterhead space above
 * it, `start` the space at its inline start, `width` the content box.
 */
interface SheetSpace {
  top: number;
  start: number;
  width: number;
}

// H:436 — 169.5mm wide, 38.1mm from the top, 23.3mm from the inline start.
const INVOICE_SPACE: SheetSpace = { top: 38.1, start: 23.3, width: 169.5 };

const SHEET_SPACE: Record<PrintSheetKind, SheetSpace> = {
  invoice: INVOICE_SPACE,
  // H:456 — 178.1mm wide, 42.3mm from the top, 19mm from the inline start.
  prescription: { top: 42.3, start: 19, width: 178.1 },
  // No design draws it (Q-M7): the invoice sheet's letterhead space.
  purchaseOrder: INVOICE_SPACE,
};

/** The A4 paper, in millimetres. */
const PAPER = { width: 210, height: 297 } as const;

/**
 * Every page's room below the content (160), clear of the printer's unprintable edge. The sheet's
 * own bottom padding holds it, cloned on every page (`SHEET_PAGE_BOX`) — not a page margin: see
 * `printPageRules`.
 */
const PAGE_BOTTOM = 12;

/**
 * How far the page number's line sits above the paper's bottom edge: in the bottom room, level
 * with where the page number always printed (160).
 */
const NUMBER_LIFT = 4.2;

/**
 * Where the page number sits across (160): a one-digit "n/N" (`NUMBER_WIDTH`, 2.9mm Arial) starts
 * `NUMBER_GAP` right of the content box, where it always printed. It is right-aligned, so a wider
 * one ("10/13") reaches further left, never further right.
 */
const NUMBER_GAP = 1;
const NUMBER_WIDTH = 4.03;

/**
 * How wide the page number's line always is at least: its box reaches this far left of where the
 * number ends, into the page, so "100/100" (10.5mm) stays on one line even with no right margin
 * at all — Chromium wraps a margin box's text that does not fit, `nowrap` or not.
 */
const NUMBER_ROOM = 12;

/**
 * The band under the letterhead space that every page after the first adds for its running
 * line (160): that page's content starts below it, and the letterhead space stays empty.
 */
const RUNNING_BAND = 8;

/** What every page after the first repeats at its top (160): who it is for, its number and date. */
export interface PrintRunning {
  /** The patient's, the billed party's or the supplier's name. */
  name: string;
  /** The document's number as its boxes print it ("#12", "2026-27/0050", "PO #431"). */
  number: string;
  /** Its date as its boxes print it. */
  date: string;
}

/**
 * A text as a CSS string: a quote, a backslash, a control character and the two angle brackets
 * escaped, so a name can neither end the string nor the `<style>` that holds it.
 */
function cssString(text: string): string {
  const escaped = Array.from(text, (char) => {
    if (char === '\\' || char === '"') return `\\${char}`;
    const code = char.codePointAt(0) ?? 0;
    // A control character, or an angle bracket, as its hex escape: "\a ", "\3c ".
    return code < 0x20 || code === 0x7f || char === '<' || char === '>'
      ? `\\${code.toString(16)} `
      : char;
  }).join('');
  return `"${escaped}"`;
}

const mm = (value: number) => `${Number(value.toFixed(3))}mm`;

/** The margin boxes' type: the sheet's Arial, a little smaller than its text, in black ink. */
const MARGIN_TYPE =
  'font-family: Arial, Helvetica, sans-serif; font-size: 2.9mm; line-height: 1.2; color: black;';

/**
 * A sheet's own pages (160), as `@page` rules for the page named `page`.
 *
 * The first page has no top and no bottom margin. Chrome's print dialog offers its own
 * "Headers and footers" (the date, the title, the address and its page number) — on by
 * default — whenever, with Margins: Default, the FIRST page's CSS margin at the top or the bottom
 * is more than zero, and prints them in that margin: over the clinic's printed letterhead. With
 * both at zero the option is not offered, for the whole print. So the first page's letterhead
 * space is the sheet's own space above its content, and every page's bottom room is the sheet's
 * own bottom padding, cloned on each page (`SHEET_PAGE_BOX`) — no page has a bottom margin.
 *
 * No page has a left margin either: the inline start is the sheet's own padding, as it always
 * was. With Margins set to anything but Default, Chrome ignores every CSS page margin (it lays
 * the page out with its own: None 0, Minimum the printer's edge) — so whatever page 1 needs lives
 * in the sheet, and prints as it always did under every choice. Only the extras of the pages after the
 * first hang on the margins and fall away there: the band, the running line and the numbers.
 * (Minimum also moves the whole page in by the printer's edge, as it always did.)
 *
 * Every page after the first has the letterhead space and the running line's band as its top
 * margin — the name, the number and the date in its `@top-left` box, moved to the inline start by
 * its padding — so its content starts under the letterhead space, never at the paper's edge.
 * Every page prints its number as `n/total` at its bottom right: a side box (`@right-bottom`), so
 * the first page has it too. The box is right-aligned and its right edge is the paper's, so the
 * number ends at the same place under every Margins choice — under Default just right of the
 * content box, as it always printed; under Minimum, where the right margin is only the printer's
 * edge (4.23mm), still on the paper and on one line (`NUMBER_ROOM`).
 *
 * Chromium draws the page margin boxes and their `counter(page)` / `counter(pages)`, but ignores
 * `overflow` in them: the running line's name is shortened before it gets here (`runningName`).
 * Firefox honours the named page's margins but draws no margin box; Safari has no named pages,
 * so it ignores these rules and the sheet keeps its screen padding (`SHEET_PAGE_BOX`).
 *
 * The margins are written for a left-to-right print language — `PRINT_LANGUAGE` is English
 * (Q-X2); a right-to-left one must mirror the inline start and the margin boxes.
 */
function printPageRules({
  page,
  kind,
  runningLine,
}: {
  /** The sheet's page name (its CSS `page`). */
  page: string;
  kind: PrintSheetKind;
  /** The running line as it prints. */
  runningLine: string;
}): string {
  const space = SHEET_SPACE[kind];
  const right = PAPER.width - space.start - space.width;
  // The number ends this far from the paper's right edge — the box's right edge under every
  // Margins choice, so it prints there under all of them.
  const numberEnd = right - NUMBER_GAP - NUMBER_WIDTH;
  return [
    `@page ${page} {`,
    `  size: A4;`,
    `  margin: ${mm(space.top + RUNNING_BAND)} ${mm(right)} 0 0;`,
    `  @top-left { content: ${cssString(runningLine)}; vertical-align: bottom; padding-left: ${mm(space.start)}; padding-bottom: 2.5mm; white-space: nowrap; ${MARGIN_TYPE} }`,
    `  @right-bottom { content: counter(page) "/" counter(pages); vertical-align: bottom; text-align: right; margin-left: ${mm(-(numberEnd + NUMBER_ROOM))}; padding-right: ${mm(numberEnd)}; padding-bottom: ${mm(NUMBER_LIFT)}; white-space: nowrap; ${MARGIN_TYPE} }`,
    `}`,
    `@page ${page}:first {`,
    `  margin-top: 0;`,
    `  margin-bottom: 0;`,
    `  @top-left { content: none; }`,
    `}`,
    // A page's content is painted over its margin boxes: the body's white would hide the part of
    // the number that reaches left of the right margin (`NUMBER_ROOM`). The paper is white.
    `@media print { html[data-printing] body { background: transparent; } }`,
  ].join('\n');
}

const INVOICE_FOOTER = {
  footer: 'mt-[4.55mm] gap-[2.6mm] pt-[2mm]',
  thanks: 'text-[3.6mm] leading-[4.2mm]',
};

const FOOTER_STYLE: Record<PrintSheetKind, { footer: string; thanks: string }> = {
  invoice: INVOICE_FOOTER,
  prescription: {
    footer: 'mt-[4.4mm] gap-[1.45mm] pt-[1.3mm]',
    thanks: 'leading-[3.9mm]',
  },
  purchaseOrder: INVOICE_FOOTER,
};

/** How often the mark repeats: past three pages, more than the longest prescription prints. */
const MARK_ROWS = Array.from({ length: 12 }, (_, row) => row);

/**
 * A word across the sheet, behind its text, again every 70mm: any page, and any part of it the
 * browser's own Print takes, says it. Text, not a background — a print without background
 * colours keeps it — and black on paper, whatever theme is on screen.
 *
 * On paper it is `fixed`: when the sheet prints through `printDocument` (Chromium, Firefox; WebKit
 * not checked), the browser repeats it on every page, from the top of that page's content area
 * (160). A draft never prints that way — the preview prints only an approved prescription
 * (`printable={approved}`), the row actions and the drawer too — so a draft reaches paper only
 * through the browser's own Print of the preview page, which prints the one page it shows. Chromium sizes the repeated box once, so it is as tall as the shortest
 * page's content area (`--print-mark`: a page after the first, less its bottom room) — never into
 * the running line's band or the bottom room. Laid across the whole sheet instead, it printed
 * in the bottom room of every page the sheet runs over. (`!`: the main stylesheet's `absolute`
 * and `inset-0` sit in a layer above this folder's utilities.)
 */
function PrintMark({ text }: { text: string }) {
  return (
    <div
      aria-hidden="true"
      data-testid={PRINT_TEMPLATE_TEST_IDS.draftMark}
      className="pointer-events-none absolute inset-0 -z-[1] flex flex-col items-center gap-[45mm] overflow-hidden pt-[62mm] opacity-[0.14] [-webkit-print-color-adjust:exact] [print-color-adjust:exact] print:fixed! print:bottom-auto! print:h-(--print-mark)! print:text-[black]"
    >
      {MARK_ROWS.map((row) => (
        <span
          key={row}
          className="flex-none rotate-[-24deg] text-[27mm] leading-[25mm] font-bold tracking-[4mm]"
        >
          {text}
        </span>
      ))}
    </div>
  );
}

/**
 * On paper, the sheet's own page box (160), where the browser has named pages (`@supports
 * (page: a)` — Chromium, Firefox). The sheet keeps its inline start padding (no page has a left
 * margin: `printPageRules`) and drops its top padding and page size. The first page has no top
 * margin: a space before the content (`::before`, once, on the first page only) leaves the
 * letterhead space there; after the first page the page's top margin holds it. No page has a
 * bottom margin: the sheet's bottom padding, cloned on every page (`box-decoration-break: clone`,
 * Chromium 130+ and Firefox), leaves the bottom room on each — the top padding stays 0, so the
 * clone adds nothing above a later page's content. So page 1 is laid out by the sheet alone, and
 * prints where it always did even when Chrome's Margins choice drops every CSS page margin. Where
 * the browser has no named pages (Safari) the `@page` rules are ignored and the sheet keeps its
 * screen padding: page 1 leaves the letterhead space and the inline start as it always did.
 *
 * On paper the sheet has no background (the paper is white): a page's content is painted over its
 * margin boxes, and the sheet's white — printed always, `[data-print-root]` prints exact colours —
 * hid the part of the page number that reaches left of the right margin (`NUMBER_ROOM`): all of
 * it under Minimum. The body's goes too (`printPageRules`). (`!`: the main stylesheet's
 * `bg-background` sits in a layer above this folder's utilities.)
 */
const SHEET_PAGE_BOX = [
  'supports-[page:a]:print:min-h-0 supports-[page:a]:print:w-auto supports-[page:a]:print:pt-0',
  'supports-[page:a]:print:pb-(--print-bottom) supports-[page:a]:print:box-decoration-clone',
  'supports-[page:a]:print:before:block supports-[page:a]:print:before:h-(--print-top)',
  'supports-[page:a]:print:bg-transparent!',
].join(' ');

/**
 * One A4 sheet: the page, its letterhead space and the content box. It grows
 * past one page rather than clip a long bill. On screen (a preview) the sheet
 * draws the page itself; on paper its own `@page` rules do (`printPageRules`),
 * so every page keeps the letterhead space, the pages after the first repeat
 * the running line and every page is numbered.
 */
export function PrintSheet({
  kind,
  testId,
  mark,
  running,
  children,
}: {
  kind: PrintSheetKind;
  testId: string;
  /** A word across the whole sheet ("DRAFT"); none on a final document. */
  mark?: string;
  /** The name, the number and the date every page after the first repeats (160). */
  running: PrintRunning;
  children: ReactNode;
}) {
  const { t } = usePrintTranslation();
  const space = SHEET_SPACE[kind];
  // Its own page name: a preview's sheet on the screen cannot set this one's margins.
  const page = `print-sheet-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <section
      data-slot="print-sheet"
      data-testid={testId}
      lang={PRINT_LANGUAGE}
      dir={localeDirection(PRINT_LANGUAGE)}
      className={cn(
        'bg-background text-foreground min-h-[297mm] w-[210mm] ps-(--print-start) pt-(--print-top) font-[Arial,Helvetica,sans-serif] text-[3.25mm] leading-[1.2]',
        SHEET_PAGE_BOX,
        mark && 'relative isolate',
      )}
      style={
        {
          page,
          '--print-top': mm(space.top),
          '--print-start': mm(space.start),
          '--print-width': mm(space.width),
          '--print-bottom': mm(PAGE_BOTTOM),
          '--print-mark': mm(PAPER.height - space.top - RUNNING_BAND - PAGE_BOTTOM),
        } as CSSProperties
      }
    >
      {mark ? <PrintMark text={mark} /> : null}
      <div className="flex w-(--print-width) flex-col">{children}</div>
      <style data-slot="print-page-rules">
        {printPageRules({
          page,
          kind,
          runningLine: t(PRINT_TEMPLATE_KEYS.runningLine, {
            ...running,
            name: runningName(running.name),
          }),
        })}
      </style>
    </section>
  );
}

/** A titled, bordered box of the sheet. Callers set its height and padding. */
export function PrintBox({
  title,
  className,
  titleClassName,
  children,
}: {
  title: string;
  className?: string;
  /** The title's bottom padding differs per box (1.6mm invoice, 1.45mm Rx). */
  titleClassName?: string;
  children?: ReactNode;
}) {
  return (
    // A box is never cut in the middle by a page break (160): it moves to the next page whole.
    <div
      className={cn(
        'border-border-strong break-inside-avoid rounded-md border px-[2.3mm]',
        className,
      )}
    >
      <div
        className={cn(
          'border-border-strong box-content h-[3.9mm] border-b-[0.3mm] leading-[3.9mm] font-bold',
          titleClassName,
        )}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

/** What the columns of a bill's items table share: the content box less the table's two 1px borders. */
export const BILL_TABLE_WIDTH = 169.5 - 2 * (25.4 / 96);

/** A figure's cell: it never wraps, and prints at the size the table's plan gives it. */
export const PRINT_FIGURE = 'text-(length:--print-figure) whitespace-pre';

/** An items table in its frame, its columns and figures as `planPrintColumns` worked them out. */
export function PrintItemsTable({
  plan,
  testId,
  className,
  children,
}: {
  plan: PrintColumnPlan;
  testId: string;
  className?: string;
  /** The table's row groups. */
  children: ReactNode;
}) {
  // A column is known by its position; a sheet's columns never reorder. The last takes the rest.
  const columns = plan.widths.slice(0, -1).map((width, column) => ({ width, column }));
  return (
    <div className="border-border-strong mt-[1.95mm] overflow-hidden rounded-md border">
      <table
        data-testid={testId}
        className={cn('w-full table-fixed border-separate border-spacing-0', className)}
        style={{ '--print-figure': mm(3.25 * plan.scale) } as CSSProperties}
      >
        <colgroup>
          {columns.map(({ width, column }) => (
            <col
              key={column}
              className="w-(--print-column)"
              style={{ '--print-column': mm(width) } as CSSProperties}
            />
          ))}
          <col />
        </colgroup>
        {children}
      </table>
    </div>
  );
}

/** One "Label: value" row of a box (inside a `<dl>`). */
export function PrintField({
  label,
  value,
  strong = false,
  className,
  valueClassName,
}: {
  label: string;
  value: string;
  /** The value in bold (names, dates and numbers are). */
  strong?: boolean;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <div className={cn('flex justify-between leading-[5.29mm]', className)}>
      <dt>{label}</dt>
      <dd className={cn('text-end', strong && 'font-bold', valueClassName)}>{value}</dd>
    </div>
  );
}

/**
 * The footer: the thank-you line, the branch phone and its GSTIN — from the
 * organization and the branch, never the design's sample clinic; a branch without a number has no
 * such line (H:453,
 * H:510–511). The thank-you follows the clinic's first specialty; a Medical
 * sheet thanks for "medicine needs". A purchase order goes to a supplier, not
 * a patient: its first line names the clinic it is from.
 */
export function PrintFooter({
  kind,
  organization,
  branch,
  medical = false,
}: {
  kind: PrintSheetKind;
  organization: Pick<Organization, 'name' | 'specialties'>;
  branch: Pick<Branch, 'phone' | 'gstNumber'>;
  medical?: boolean;
}) {
  const { t } = usePrintTranslation();
  const style = FOOTER_STYLE[kind];
  let thanksKey: string =
    PRINT_TEMPLATE_KEYS.thanks[organization.specialties[0] ?? 'general'];
  if (medical) thanksKey = PRINT_TEMPLATE_KEYS.thanksMedicine;
  if (kind === 'purchaseOrder') thanksKey = PRINT_TEMPLATE_KEYS.purchaseOrder.issuedBy;
  return (
    <footer
      data-testid={PRINT_TEMPLATE_TEST_IDS.footer}
      className={cn(
        'border-border-strong flex break-inside-avoid flex-col items-center border-t text-center',
        style.footer,
      )}
    >
      <p className={style.thanks}>{t(thanksKey, { clinic: organization.name })}</p>
      {branch.phone.trim() ? (
        <p className="text-muted-foreground leading-[3.9mm]">
          {t(PRINT_TEMPLATE_KEYS.contact, { phone: formatAppPhone(branch.phone) })}
        </p>
      ) : null}
      {branch.gstNumber ? (
        <p className="text-muted-foreground leading-[3.9mm]">
          {t(PRINT_TEMPLATE_KEYS.gstin, { gstin: branch.gstNumber })}
        </p>
      ) : null}
    </footer>
  );
}
