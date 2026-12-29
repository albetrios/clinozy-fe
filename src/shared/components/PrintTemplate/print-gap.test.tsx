import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { FormatLocaleTag } from '@/lib/i18n/intl-config.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';
import { invoiceDetail } from '@/tests/utils/invoice-doubles.ts';
import { invoiceRecord } from '@/tests/utils/payments-doubles.ts';

import { InvoicePrint } from './InvoicePrint/index.ts';
import { PRINT_TEMPLATE_TEST_IDS } from './print-template.constants.ts';
import { PurchaseOrderPrint } from './PurchaseOrderPrint/index.ts';

/*
 * The figures of a printed items table never touch (bug 30). Nothing is laid
 * out here, so the sheet's own column widths, paddings and text size are read
 * from what it renders, and each figure is measured in Arial's own widths.
 */

/** What a table of 169.5mm with a 1px border at both sides has for its columns. */
const TABLE = 169.5 - 2 * (25.4 / 96);

/** The columns' widths at the design, the last one what is left. */
const CLINIC_DESIGN = [60.2, 16.9, 15, 17.2, 21.1, 15.9];
const MEDICAL_DESIGN = [45.3, 16.9, 14.9, 15, 17.2, 21.1, 15.9];
const ORDER_DESIGN = [52, 24, 16, 13, 13, 22];

const mm = (text: string | null | undefined) =>
  Number.parseFloat(/[\d.]{1,12}mm/.exec(text ?? '')?.[0] ?? '');

/** The width of a figure in Arial, in ems; "I" is narrow, other capitals 0.722. */
const ems = (text: string) =>
  [...text].reduce((sum, character) => {
    if (/[\s.,I]/u.test(character)) return sum + 0.278;
    if (/[A-Z]/.test(character)) return sum + 0.722;
    if (character === '%') return sum + 0.889;
    return sum + 0.556;
  }, 0);

function columnWidths(table: HTMLElement): number[] {
  return [...table.querySelectorAll('col')]
    .map((col) => mm(col.getAttribute('style') ?? col.className))
    .filter((width) => !Number.isNaN(width));
}

/** Where a one-line cell's figure prints: its two edges from the cell's start. */
function figureEdges(cell: HTMLTableCellElement, width: number, size: number) {
  const pad = mm(/pe-\S+/.exec(cell.className)?.[0]) || 0;
  const printed = ems(cell.textContent) * size;
  const spare = Math.max(0, width - pad - printed);
  const left = cell.className.includes('text-end') ? spare : spare / 2;
  return { left, right: left + printed };
}

/** The smallest room between two figures side by side, or the last and the table's end, in millimetres. */
function smallestGap(table: HTMLElement): number {
  const widths = columnWidths(table);
  widths.push(TABLE - widths.reduce((sum, width) => sum + width, 0));
  const size = mm(table.getAttribute('style')) || 3.25;
  const gaps: number[] = [];
  for (const row of table.querySelectorAll('tbody tr, tfoot tr')) {
    let column = 0;
    let offset = 0;
    // No figure yet: a name, pack size or batch before it wraps in its own padding.
    let before = -10;
    for (const cell of row.querySelectorAll('td')) {
      const width = widths
        .slice(column, column + cell.colSpan)
        .reduce((sum, value) => sum + value, 0);
      if (cell.textContent && !cell.className.includes('wrap-anywhere')) {
        const { left, right } = figureEdges(cell, width, size);
        gaps.push(offset + left - before);
        before = offset + right;
      }
      column += cell.colSpan;
      offset += width;
    }
    gaps.push(offset - before);
  }
  return Math.min(...gaps);
}

type Line = InvoiceRecord['items'][number];

/** A bill of one line at `rate`, 18% GST on top, as the server prices it. */
function billOf(rate: number, type: 'clinic' | 'medical'): InvoiceRecord {
  const gstAmount = Math.round(rate * 18) / 100;
  const amount = Math.min(rate + gstAmount, 9_999_999_999.99);
  const line: Line = {
    id: 'iitm_line0000000000000000',
    lineNumber: 1,
    offeringId: null,
    medicineId: null,
    name: 'Bridal package with every visit',
    description: null,
    packSize: type === 'medical' ? '1*10 TABLETS' : null,
    hsnCode: type === 'medical' ? '30049099' : null,
    qty: 1,
    rate,
    discountPct: 0,
    discountAmount: 0,
    gstPct: 18,
    isGstInclusive: false,
    taxableAmount: rate,
    gstAmount,
    amount,
    suggestionId: null,
    patientOfferingId: null,
    treatmentIds: [],
    batchNo: null,
  };
  return invoiceRecord({
    type,
    items: [line],
    subtotal: rate,
    discountTotal: 0,
    overallDiscount: 0,
    taxableTotal: rate,
    gstTotal: gstAmount,
    total: amount,
    paid: 0,
    due: amount,
    remark: null,
  });
}

function printBill(invoice: InvoiceRecord): HTMLElement {
  const detail = invoiceDetail(invoice);
  render(
    <InvoicePrint
      invoice={detail.invoice}
      party={detail.party}
      organization={detail.sheet.organization}
      branch={detail.sheet.branch}
    />,
  );
  return screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceItems);
}

/** A purchase order of one line; `rate` in paise. */
function printOrder(rate: number, qty: number, batchNo = 'ASC002'): HTMLElement {
  render(
    <PurchaseOrderPrint
      order={{
        seq: 431,
        date: '2026-09-25',
        stage: 'received',
        supplierBillNo: '1631',
        items: [
          {
            medicineId: 'med_ascorbic0000000000000',
            qty,
            free: 0,
            rate,
            batchNo,
            expiry: '12/27',
            received: true,
          },
        ],
        paid: 0,
      }}
      itemNames={['Ascorbic Serum']}
      supplier={{ name: 'Shree Ramdev', phone: null, gstNumber: null }}
      organization={{ name: 'Cresence Skin', specialties: ['skin'], currency: 'INR' }}
      branch={{ phone: '+917490020099', gstNumber: null }}
    />,
  );
  return screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.purchaseOrderItems);
}

const STYLES: readonly (readonly [FormatLocaleTag, 'auto' | 'code'])[] = [
  ['en-IN', 'auto'],
  ['en-US', 'auto'],
  ['de-DE', 'auto'],
  ['en-IN', 'code'],
  ['en-US', 'code'],
  ['de-DE', 'code'],
];

describe('the figures of a printed items table', () => {
  afterEach(() => {
    useLocaleStore.setState({ formatLocale: 'en-US', currencyDisplay: 'auto' });
  });

  it.each(STYLES)(
    'stay clear of each other up to the largest bill (%s, %s)',
    (formatLocale, currencyDisplay) => {
      useLocaleStore.setState({ formatLocale, currencyDisplay });
      const gaps: Record<string, number> = {};
      for (const type of ['clinic', 'medical'] as const) {
        for (const rate of [
          50_000, 150_000, 178_000, 847_457, 90_00_000, 9_999_999_999.99,
        ]) {
          gaps[`${type} ${rate}`] = smallestGap(printBill(billOf(rate, type)));
          cleanup();
        }
      }
      for (const [rate, qty] of [
        [17_700_000, 1],
        [99_999_999, 9999],
        [999_999_999_999, 1],
      ] as const) {
        gaps[`order ${rate}`] = smallestGap(printOrder(rate, qty));
        cleanup();
      }
      expect(Object.entries(gaps).filter(([, gap]) => gap < 1.45)).toEqual([]);
    },
  );

  it.each([
    ['clinic', CLINIC_DESIGN],
    ['medical', MEDICAL_DESIGN],
  ] as const)('leave a small %s bill the design’s widths', (type, design) => {
    useLocaleStore.setState({ formatLocale: 'en-IN' });
    for (const rate of [0, 500, 3500, 7000, 33_000]) {
      const table = printBill(billOf(rate, type));
      expect(columnWidths(table)).toEqual(design);
      expect(mm(table.getAttribute('style')) || 3.25).toBe(3.25);
      cleanup();
    }
  });

  it('leave a small order the design’s widths, and wrap a long batch in its own cell', () => {
    useLocaleStore.setState({ formatLocale: 'en-IN' });
    expect(columnWidths(printOrder(18_200, 5))).toEqual(ORDER_DESIGN);
    cleanup();
    expect(columnWidths(printOrder(18_200, 5, 'WWWWWMMMMMWWWWWMMMMM'))).toEqual(
      ORDER_DESIGN,
    );
    expect(screen.getByText('WWWWWMMMMMWWWWWMMMMM')).toHaveClass(
      'wrap-anywhere',
      'px-[0.75mm]',
    );
  });
});
