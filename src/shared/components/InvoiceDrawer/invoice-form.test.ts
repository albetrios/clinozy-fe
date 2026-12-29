import { describe, expect, it } from 'vitest';

import {
  invoiceDetail,
  TEST_DOCTOR_ID,
  TEST_PEEL_ID,
} from '@/tests/utils/invoice-doubles.ts';
import {
  invoiceRecord,
  TEST_MONEY_BRANCH_ID,
  TEST_MONEY_CONTACT_ID,
  TEST_MONEY_PATIENT_ID,
} from '@/tests/utils/payments-doubles.ts';

import {
  blankLine,
  copiedInvoiceForm,
  emptyInvoiceForm,
  invoiceFormOf,
  type InvoiceFormValues,
  invoiceInputOf,
  namedLines,
  overallDiscountPaise,
  paidNowSplits,
  paidNowTotal,
  percentOf,
  sentLines,
} from './invoice-form.ts';
import { draftFigures, saleDraftOf } from './sale-form.ts';

const VESU = 'brn_thsaog1i8bv6m9rd9ucoy';

const peel = { ...blankLine(), offeringId: TEST_PEEL_ID, name: 'Research Peel' };

const values = (overrides: Partial<InvoiceFormValues> = {}): InvoiceFormValues => ({
  ...emptyInvoiceForm('2026-10-10', { branchId: TEST_MONEY_BRANCH_ID }),
  party: {
    kind: 'patient',
    id: TEST_MONEY_PATIENT_ID,
    contactId: TEST_MONEY_CONTACT_ID,
    name: 'Kavya Mehta',
    phone: null,
  },
  items: [{ ...peel, qty: 2, discountPct: 12.345 }, blankLine()],
  ...overrides,
});

describe('the Invoice drawer’s form (KICKOFF §6.9)', () => {
  it('starts a new invoice with one blank row and one empty UPI row, today', () => {
    expect(emptyInvoiceForm('2026-10-10')).toMatchObject({
      type: 'clinic',
      items: [blankLine()],
      paidNow: [{ mode: 'upi', amount: 0 }],
      overallDiscountPct: '',
      overallDiscount: '',
      date: '2026-10-10',
      party: null,
    });
  });

  it('reads the percent field’s text — nothing or a stray point is 0, past 100 is 100', () => {
    expect(percentOf('')).toBe(0);
    expect(percentOf('.')).toBe(0);
    expect(percentOf('12.5')).toBe(12.5);
    expect(percentOf('140')).toBe(100);
  });

  it('records "Paid now" as one split per mode, the empty rows left out', () => {
    const rows = [
      { mode: 'cash' as const, amount: 10_000 },
      { mode: 'upi' as const, amount: 0 },
      { mode: 'cash' as const, amount: 5_000 },
    ];
    expect(paidNowSplits(rows)).toEqual([{ mode: 'cash', amount: 15_000 }]);
    expect(paidNowTotal(rows)).toBe(15_000);
  });

  it('sends the rows with an offering, each with its place in the form', () => {
    const items = [blankLine(), { ...peel, qty: 1 }, { ...blankLine(), name: 'Gone' }];
    expect(sentLines(items).map(({ row }) => row)).toEqual([1]);
    expect(namedLines(items)).toHaveLength(2);
  });

  it('writes an invoice’s input — the contact, the lines by offering, the money in rupees — and nothing of the price', () => {
    const input = invoiceInputOf(
      values({
        overallDiscount: '150.5',
        remark: 'Second sitting',
        teamIds: [TEST_DOCTOR_ID],
        paidNow: [
          { mode: 'cash', amount: 50_000 },
          { mode: 'upi', amount: 12_345 },
        ],
      }),
      'brn_fallback',
    );
    expect(input).toEqual({
      type: 'clinic',
      branchId: TEST_MONEY_BRANCH_ID,
      contactId: TEST_MONEY_CONTACT_ID,
      teamIds: [TEST_DOCTOR_ID],
      items: [
        {
          id: null,
          offeringId: TEST_PEEL_ID,
          qty: 2,
          discountPct: 12.345,
          description: '',
          suggestionId: null,
          treatmentIds: [],
        },
      ],
      overallDiscount: 150.5,
      date: '2026-10-10',
      remark: 'Second sitting',
      prescriptionId: null,
      paidNow: [
        { mode: 'cash', amount: 500 },
        { mode: 'upi', amount: 123.45 },
      ],
    });
    expect(overallDiscountPaise({ overallDiscount: '' })).toBe(0);
  });

  it('opens a saved invoice as its form — the lines by id, the overall discount in rupees, nothing paid now', () => {
    const detail = invoiceDetail(
      invoiceRecord({ overallDiscount: 50, teamIds: [TEST_DOCTOR_ID], remark: null }),
    );
    const form = invoiceFormOf(detail);
    expect(form).toMatchObject({
      type: 'consultation',
      branchId: TEST_MONEY_BRANCH_ID,
      overallDiscount: '50',
      remark: '',
      paidNow: [{ mode: 'upi', amount: 0 }],
      teamIds: [TEST_DOCTOR_ID],
      party: {
        kind: 'patient',
        id: TEST_MONEY_PATIENT_ID,
        contactId: TEST_MONEY_CONTACT_ID,
        name: 'Kavya Mehta',
      },
    });
    expect(form.items).toEqual([
      expect.objectContaining({
        id: 'iitm_7ocmisga5mzisg1w1uok1',
        offeringId: 'off_3f4nzxf53tfyf9k6hlna1',
        name: 'Consultation',
        qty: 1,
        discountPct: 0,
      }),
    ]);
  });

  it('opens a line’s description to edit, sends it as typed and a cleared one as none', () => {
    const saved = invoiceRecord();
    const detail = invoiceDetail(
      invoiceRecord({
        items: [{ ...saved.items[0]!, description: '+2 sessions free' }],
      }),
    );
    const form = invoiceFormOf(detail);
    expect(form.items[0]?.description).toBe('+2 sessions free');
    expect(invoiceFormOf(invoiceDetail(saved)).items[0]?.description).toBe('');

    const cleared = invoiceInputOf(
      { ...form, items: [{ ...form.items[0]!, description: '' }] },
      'brn_fallback',
    );
    expect(cleared.items[0]?.description).toBe('');
  });

  it('copies what a saved invoice bills — lines, discounts, party, team, remark — today, nothing paid (Copy invoice)', () => {
    const detail = invoiceDetail(
      invoiceRecord({ teamIds: [TEST_DOCTOR_ID], remark: 'From today’s visit' }),
    );
    // Copied at another branch than the one it was raised at.
    const copy = copiedInvoiceForm(detail, '2026-10-11', VESU);
    expect(copy).toMatchObject({
      type: 'consultation',
      // Filed where it is raised, like any new invoice.
      branchId: VESU,
      teamIds: [TEST_DOCTOR_ID],
      remark: 'From today’s visit',
      date: '2026-10-11',
      paidNow: [{ mode: 'upi', amount: 0 }],
      prescriptionId: null,
    });
    // A new line each — no saved id, no plan row or treatment of the original's.
    expect(copy.items).toEqual([
      expect.objectContaining({
        id: null,
        offeringId: 'off_3f4nzxf53tfyf9k6hlna1',
        suggestionId: null,
        treatmentIds: [],
      }),
    ]);
  });

  it('copies a Medical sale’s invoice as a blank clinic invoice — the Invoices room bills no medicine (MD28)', () => {
    const detail = invoiceDetail(invoiceRecord({ type: 'medical' }));
    expect(copiedInvoiceForm(detail, '2026-10-11', VESU)).toMatchObject({
      type: 'clinic',
      branchId: VESU,
      items: [blankLine()],
      party: null,
    });
  });
});

describe('a Medical sale’s form (MD19: the server draws and prices it)', () => {
  const azel = {
    ...blankLine(),
    medicineId: 'med_azel00000000000000000',
    name: 'Azelaic gel 15g',
    rate: 100_000,
  };
  // Not listed: its rows are at the price they were filled with (`sale-bill.test.ts` has the packs)
  const catalog = { byKey: new Map() };
  const sale = (overrides: Partial<InvoiceFormValues> = {}): InvoiceFormValues => ({
    ...values({ type: 'medical', items: [{ ...azel, qty: 2 }, blankLine()] }),
    ...overrides,
  });

  it('works out the draft: the named lines, the overall percent in paise, the balance', () => {
    const figures = draftFigures(
      sale({ overallDiscountPct: '10', paidNow: [{ mode: 'cash', amount: 50_000 }] }),
      catalog,
    );
    expect(figures.overallDiscount).toBe(20_000);
    expect(figures.totals.bill).toBe(180_000);
    expect(figures.balance).toEqual({
      bill: 180_000,
      paid: 50_000,
      due: 130_000,
      status: 'partial',
    });
  });

  it('hands the room’s write its sale: the buyer’s contact, the medicines, the discount and "Paid now" in rupees', () => {
    const draft = saleDraftOf(
      sale({
        overallDiscountPct: '5',
        remark: '  Second sitting  ',
        teamIds: [TEST_DOCTOR_ID],
        prescriptionId: 'rx_rx5800000000000000000',
        paidNow: [
          { mode: 'cash', amount: 50_000 },
          { mode: 'upi', amount: 0 },
        ],
      }),
      { contactId: TEST_MONEY_CONTACT_ID, fallbackBranchId: 'fallback', catalog },
    );
    expect(draft).toEqual({
      branchId: TEST_MONEY_BRANCH_ID,
      contactId: TEST_MONEY_CONTACT_ID,
      // No rate, no name, no free line: the server prices each medicine (MD19).
      items: [
        {
          medicineId: 'med_azel00000000000000000',
          qty: 2,
          discountPct: 0,
          description: null,
        },
      ],
      overallDiscount: 100,
      memberIds: [TEST_DOCTOR_ID],
      prescriptionId: 'rx_rx5800000000000000000',
      remark: 'Second sitting',
      payment: { splits: [{ mode: 'cash', amount: 500 }] },
    });
  });

  it('sends each medicine once — its rows’ packs added up, their discount by what they cost', () => {
    const draft = saleDraftOf(
      sale({
        items: [
          { ...azel, qty: 2, discountPct: 10 },
          { ...azel, qty: 1, discountPct: 0 },
          blankLine(),
        ],
      }),
      { contactId: TEST_MONEY_CONTACT_ID, fallbackBranchId: 'fallback', catalog },
    );
    expect(draft.items).toEqual([
      {
        medicineId: 'med_azel00000000000000000',
        qty: 3,
        discountPct: 6.67,
        description: null,
      },
    ]);
  });

  it('weighs rows’ discounts, and the overall percent, by what their packs cost', () => {
    const packs = [
      { qty: 2, rate: 10_000 },
      { qty: 9, rate: 12_000 },
    ];
    const listed = {
      byKey: new Map([['med_azel00000000000000000', { packs, price: 10_000 }]]),
    } as never;
    const draft = saleDraftOf(
      sale({
        items: [
          { ...azel, qty: 2, discountPct: 10 },
          { ...azel, qty: 1 },
        ],
        overallDiscountPct: '10',
      }),
      {
        contactId: TEST_MONEY_CONTACT_ID,
        fallbackBranchId: 'fallback',
        catalog: listed,
      },
    );
    // ₹180 and ₹120: ₹20 off ₹320, then a tenth of ₹300
    expect(draft.items[0]).toMatchObject({ qty: 3, discountPct: 6.25 });
    expect(draft.overallDiscount).toBe(30);
  });

  it('carries a medicine’s description — the first one its rows typed, trimmed', () => {
    const draft = saleDraftOf(
      sale({
        items: [
          { ...azel, qty: 1, description: '   ' },
          { ...azel, qty: 1, description: ' Apply at night ' },
          { ...azel, qty: 1, description: 'Twice a day' },
        ],
      }),
      { contactId: TEST_MONEY_CONTACT_ID, fallbackBranchId: 'fallback', catalog },
    );
    expect(draft.items).toEqual([
      expect.objectContaining({ qty: 3, description: 'Apply at night' }),
    ]);
  });

  it('files under the fallback branch when none is set, and sends no payment when nothing is paid now', () => {
    const draft = saleDraftOf(sale({ branchId: null, remark: '' }), {
      contactId: TEST_MONEY_CONTACT_ID,
      fallbackBranchId: VESU,
      catalog,
    });
    expect(draft).toMatchObject({ branchId: VESU, remark: null, payment: null });
  });
});
