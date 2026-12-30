import './print-template.css';

import type { CSSProperties, ReactNode } from 'react';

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

// H:436 — 169.5mm wide, 38.1mm from the top, 23.3mm from the inline start.
const INVOICE_SPACE = { sheet: 'pt-[38.1mm] ps-[23.3mm]', content: 'w-[169.5mm]' };

const SHEET_SPACE: Record<PrintSheetKind, { sheet: string; content: string }> = {
  invoice: INVOICE_SPACE,
  // H:456 — 178.1mm wide, 42.3mm from the top, 19mm from the inline start.
  prescription: { sheet: 'pt-[42.3mm] ps-[19mm]', content: 'w-[178.1mm]' },
  // No design draws it (Q-M7): the invoice sheet's letterhead space.
  purchaseOrder: INVOICE_SPACE,
};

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
 */
function PrintMark({ text }: { text: string }) {
  return (
    <div
      aria-hidden="true"
      data-testid={PRINT_TEMPLATE_TEST_IDS.draftMark}
      className="pointer-events-none absolute inset-0 -z-[1] flex flex-col items-center gap-[45mm] overflow-hidden pt-[62mm] opacity-[0.14] [-webkit-print-color-adjust:exact] [print-color-adjust:exact] print:text-[black]"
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
 * One A4 sheet: the page, its letterhead space and the content box. It grows
 * past one page rather than clip a long bill.
 */
export function PrintSheet({
  kind,
  testId,
  mark,
  children,
}: {
  kind: PrintSheetKind;
  testId: string;
  /** A word across the whole sheet ("DRAFT"); none on a final document. */
  mark?: string;
  children: ReactNode;
}) {
  const space = SHEET_SPACE[kind];
  return (
    <section
      data-slot="print-sheet"
      data-testid={testId}
      lang={PRINT_LANGUAGE}
      dir={localeDirection(PRINT_LANGUAGE)}
      className={cn(
        'bg-background text-foreground min-h-[297mm] w-[210mm] font-[Arial,Helvetica,sans-serif] text-[3.25mm] leading-[1.2]',
        space.sheet,
        mark && 'relative isolate',
      )}
    >
      {mark ? <PrintMark text={mark} /> : null}
      <div className={cn('flex flex-col', space.content)}>{children}</div>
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
    <div className={cn('border-border-strong rounded-md border px-[2.3mm]', className)}>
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

const millimetres = (value: number) => `${Number(value.toFixed(3))}mm`;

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
        style={{ '--print-figure': millimetres(3.25 * plan.scale) } as CSSProperties}
      >
        <colgroup>
          {columns.map(({ width, column }) => (
            <col
              key={column}
              className="w-(--print-column)"
              style={{ '--print-column': millimetres(width) } as CSSProperties}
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
        'border-border-strong flex flex-col items-center border-t text-center',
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
