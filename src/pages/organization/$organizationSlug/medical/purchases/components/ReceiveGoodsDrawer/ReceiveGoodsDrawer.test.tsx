import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/api/app/medicines-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllMedicines: vi.fn(),
}));
vi.mock('../../../shared/medical-records-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  receivePurchaseOrder: vi.fn(),
}));
import { fetchAllMedicines } from '@/shared/api/app/medicines-api.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi, withoutBidiMarks } from '@/tests/utils/bidi-marks.ts';
import { expectAsksAndKeeps } from '@/tests/utils/discard-prompt.ts';
import { medicineRow, purchaseOrderRow } from '@/tests/utils/medical-doubles.ts';

import {
  renderMedicalDrawer,
  resetMedicalRoutes,
} from '../../../__tests__/integration/medical-test-router.tsx';
import { receivePurchaseOrder } from '../../../shared/medical-records-api.ts';
import { typedMedicineKey } from '../PurchaseOrderDrawer/purchase-order-form.ts';
import {
  emptyUnexpectedLine,
  expiryProblems,
  isShortLine,
  medicineMrpPrefills,
  overOrderedLines,
  receiveInputOf,
  type ReceiveLineValues,
  receiveTotal,
  unexpectedProblems,
} from './receive-form.ts';
import { ReceiveGoodsDrawer } from './ReceiveGoodsDrawer.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: notifyMock,
  TOAST_DURATION_MS: { default: 5200, error: 9000, undo: 10_000 },
}));

const D = 'receive-goods-drawer';
const setup = () =>
  userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

const KR_ID = 'sup_krmedical000000000000';
const EPRIVA_ID = 'med_epriva000000000000000';
const GLYCOLAC_ID = 'med_glyco0000000000000000';
const AZELAN_ID = 'med_azelan000000000000000';
const EPRIVA_LINE_ID = 'mpoi_epriva00000000000000';
const GLYCOLAC_LINE_ID = 'mpoi_glyco000000000000000';

/** PO #430 from K R Medical Agency, Ordered: Epriva Tab 10 + 2 at ₹212, Glycolac Cream 4 at ₹529. */
const ORDER = purchaseOrderRow({
  seq: 430,
  stage: 'ordered',
  apiStage: 'ordered',
  receivedAt: null,
  supplier: { id: KR_ID, name: 'K R Medical Agency', phone: null, gstNumber: null },
  lines: [
    {
      id: EPRIVA_LINE_ID,
      lineNo: 1,
      medicineId: EPRIVA_ID,
      medicineName: 'Epriva Tab',
      qty: 10,
      free: 2,
      rate: 212,
      amount: 2120,
      gstPercent: 12,
      gstInclusive: true,
      taxable: 1892.86,
      gst: 227.14,
      received: null,
      receivedQty: null,
      receivedFree: null,
      short: false,
      batchNo: null,
      expiry: null,
    },
    {
      id: GLYCOLAC_LINE_ID,
      lineNo: 2,
      medicineId: GLYCOLAC_ID,
      medicineName: 'Glycolac Cream',
      qty: 4,
      free: 0,
      rate: 529,
      amount: 2116,
      gstPercent: 12,
      gstInclusive: true,
      taxable: 1889.29,
      gst: 226.71,
      received: null,
      receivedQty: null,
      receivedFree: null,
      short: false,
      batchNo: null,
      expiry: null,
    },
  ],
  itemCount: 2,
  freeCount: 2,
  total: 4236,
  paid: 0,
  due: 0,
  paymentStatus: 'unpaid',
});

/** The store's medicines: Azelan on K R Medical Agency's price list at ₹190. */
const CATALOGUE = [
  medicineRow({
    id: AZELAN_ID,
    name: 'Azelan 20% Cream',
    supplierRates: [
      {
        supplierId: KR_ID,
        supplierName: 'K R Medical Agency',
        rate: 190,
        free: 0,
        leadDays: 1,
      },
    ],
  }),
  medicineRow({ id: EPRIVA_ID, name: 'Epriva Tab' }),
];

beforeEach(() => {
  vi.resetAllMocks();
  viewport.tier = 'desktop';
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  signInTestMember();
  vi.mocked(fetchAllMedicines).mockResolvedValue(CATALOGUE);
  vi.mocked(receivePurchaseOrder).mockResolvedValue(
    purchaseOrderRow({ ...ORDER, stage: 'received', apiStage: 'received' }),
  );
});
afterEach(() => resetMedicalRoutes());

/** An ordered line of #430 — Epriva Tab, 10 + 2 free at ₹212 (paise in the form). */
const ORDERED: ReceiveLineValues = {
  lineId: EPRIVA_LINE_ID,
  medicineId: EPRIVA_ID,
  name: 'Epriva Tab',
  qty: 10,
  free: 2,
  received: 10,
  receivedFree: 2,
  amount: 212_000,
  rate: 21_200,
  mrp: 0,
  arrived: true,
  batchNo: ' ',
  expiry: '',
  unexpected: false,
};

/** An unexpected line with Azelan picked: 2 at ₹190, batch AZ900. */
const AZELAN: ReceiveLineValues = {
  ...emptyUnexpectedLine(),
  medicineId: AZELAN_ID,
  name: 'Azelan 20% Cream',
  qty: 2,
  rate: 19_000,
  batchNo: 'AZ900',
  expiry: '06/28',
};

describe('receive-form (medical.md:269–279)', () => {
  it('needs an arrived line’s expiry as "MM/YY"; each ordered line goes by its id, one that did not arrive with nothing', () => {
    const line = ORDERED;
    expect(
      expiryProblems([
        { ...line, arrived: true },
        { ...line, arrived: true, expiry: '13/27' },
        { ...line, arrived: true, expiry: '12/27' },
        { ...line, arrived: false },
      ]),
    ).toEqual([
      { index: 0, problem: 'missing' },
      { index: 1, problem: 'invalid' },
    ]);
    expect(
      receiveInputOf({
        lines: [
          { ...line, arrived: true, expiry: '12/27' },
          { ...line, arrived: false, expiry: '12/27' },
        ],
        note: '',
      }),
    ).toEqual({
      lines: [
        {
          id: EPRIVA_LINE_ID,
          arrived: true,
          batchNo: null,
          expiry: '12/27',
          mrp: null,
          received: 10,
          receivedFree: 2,
        },
        { id: EPRIVA_LINE_ID, arrived: false, batchNo: null, expiry: null, mrp: null },
      ],
      extras: [],
      note: null,
    });
  });

  it('sends no batch or expiry for a ticked line none of which came, whatever was typed', () => {
    const none = { ...ORDERED, received: 0, receivedFree: 0, batchNo: 'B1' };
    const { lines } = receiveInputOf({
      lines: [
        { ...none, expiry: '13/28' },
        { ...none, expiry: '06/28' },
      ],
      note: '',
    });
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toMatchObject({
        arrived: true,
        received: 0,
        batchNo: null,
        expiry: null,
      });
    }
  });

  it('starts an ordered line without an MRP at its medicine’s; one with an MRP, an unexpected one or an unknown medicine keeps its own (F5)', () => {
    const mrps = new Map([[EPRIVA_ID, 125.55]]);
    expect(
      medicineMrpPrefills(
        [
          ORDERED,
          { ...ORDERED, mrp: 13_000 },
          { ...AZELAN, medicineId: EPRIVA_ID },
          { ...ORDERED, medicineId: AZELAN_ID },
        ],
        (id) => mrps.get(id),
      ),
    ).toEqual([{ index: 0, mrp: 12_555 }]);
  });

  it('sends an unexpected line once its medicine is picked, without an id, in rupees; a blank one is left out (H:5388, MD26)', () => {
    const blank = emptyUnexpectedLine();
    expect(blank).toMatchObject({
      lineId: null,
      medicineId: null,
      qty: 1,
      arrived: true,
      unexpected: true,
    });
    const typed = { ...AZELAN, medicineId: typedMedicineKey('Azel cream'), name: '' };
    const lines = [{ ...ORDERED, expiry: '12/27' }, AZELAN, typed, blank];
    expect(receiveInputOf({ lines, note: ' 30 DAYS DUE ' })).toEqual({
      note: '30 DAYS DUE',
      lines: [
        {
          id: EPRIVA_LINE_ID,
          arrived: true,
          batchNo: null,
          expiry: '12/27',
          mrp: null,
          received: 10,
          receivedFree: 2,
        },
      ],
      extras: [
        {
          medicineId: AZELAN_ID,
          qty: 2,
          free: 0,
          rate: 190,
          mrp: null,
          batchNo: 'AZ900',
          expiry: '06/28',
        },
        {
          medicineId: null,
          newMedicineName: 'Azel cream',
          qty: 2,
          free: 0,
          rate: 190,
          mrp: null,
          batchNo: 'AZ900',
          expiry: '06/28',
        },
      ],
    });
    // The blank line asks for nothing; a picked one is checked like an ordered one.
    expect(expiryProblems([blank, { ...AZELAN, expiry: '' }])).toEqual([
      { index: 1, problem: 'missing' },
    ]);
    // Ticked ✗, an unexpected line is not sent either.
    expect(
      receiveInputOf({ lines: [{ ...AZELAN, arrived: false }], note: '' }).extras,
    ).toEqual([]);
  });

  it('names an unexpected line with no count or no rate, and bills what comes in', () => {
    const lines = [
      { ...ORDERED, expiry: '12/27' },
      { ...AZELAN, qty: 0 },
      { ...AZELAN, rate: 0 },
      emptyUnexpectedLine(),
    ];
    expect(unexpectedProblems(lines)).toEqual({ qty: [1], packs: [], rate: [2] });
    // The ordered line's ₹2,120 and 2 × ₹190, in paise; free units cost nothing.
    expect(receiveTotal([ORDERED, { ...AZELAN, free: 3 }])).toBe(212_000 + 38_000);
    expect(receiveTotal([{ ...AZELAN, arrived: false }])).toBe(0);
  });

  // feat-short-delivery A-7: the packs that came, never more than ordered; the bill follows them.
  it('bills an ordered line for what came, marks it short, and names a count above the order', () => {
    const short = { ...ORDERED, received: 8, receivedFree: 1 };
    expect(receiveTotal([short])).toBe(169_600);
    expect(isShortLine(short)).toBe(true);
    expect(isShortLine(ORDERED)).toBe(false);
    expect(overOrderedLines([ORDERED, { ...ORDERED, received: 11 }, AZELAN])).toEqual([
      1,
    ]);
    expect(receiveInputOf({ lines: [short], note: '' }).lines[0]).toMatchObject({
      received: 8,
      receivedFree: 1,
    });
  });
});

describe('ReceiveGoodsDrawer (medical.md:269–279)', () => {
  it('ticks every line, needs each arrived expiry, and marks the order received', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    expect(drawer).toHaveTextContent(
      `${fsi('K R Medical Agency')} · tick each item and enter batch & expiry`,
    );
    expect(within(drawer).getAllByTestId(`${D}-lines-row`)).toHaveLength(2);
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent('₹4,236');
    // The chip row (H:5394): the supplier in sky, the lines and their bill.
    const badges = within(drawer).getByTestId(`${D}-badges`);
    expect([...badges.children].map((badge) => badge.textContent)).toEqual([
      'K R Medical Agency',
      '2 items',
      '₹4,236',
    ]);
    // The section's heading shows (H:5388), and names the table's group.
    expect(
      within(drawer).getByRole('group', { name: 'Tick what arrived' }),
    ).toBeInTheDocument();
    // A long sub wraps to a second line on a phone instead of being cut.
    expect(
      within(drawer).getByText(
        `${fsi('K R Medical Agency')} · tick each item and enter batch & expiry`,
      ),
    ).toHaveClass('max-md:line-clamp-2', 'max-md:whitespace-normal');
    expect(await axeForDialog(drawer)).toHaveNoViolations();

    // Nothing typed: each arrived line's expiry is asked for.
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Enter the expiry');

    // The second line did not come; the first came without a batch number.
    const [first, second] = within(drawer).getAllByTestId(`${D}-lines-arrived`);
    if (!(first && second)) throw new Error('expected two lines');
    expect(first).toHaveAttribute('aria-pressed', 'true');
    await user.click(second);
    expect(second).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAccessibleName('Not arrived');
    const [expiry] = within(drawer).getAllByTestId(`${D}-lines-expiry`);
    if (!expiry) throw new Error('expected an expiry cell');
    await user.type(expiry, '12/27');

    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notifyMock.success).toHaveBeenCalledWith(
      'Goods received · stock and free quantity added',
    );
    // Each ordered line by its id; an empty batch is the server's "NEW-430".
    expect(receivePurchaseOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        id: ORDER.id,
        input: {
          lines: [
            {
              id: EPRIVA_LINE_ID,
              arrived: true,
              batchNo: null,
              expiry: '12/27',
              // The order gave no MRP: the line started at Epriva's ₹650 (F5).
              mrp: 650,
              // What came — what was ordered until changed (feat-short-delivery).
              received: 10,
              receivedFree: 2,
            },
            {
              id: GLYCOLAC_LINE_ID,
              arrived: false,
              batchNo: null,
              expiry: null,
              mrp: null,
            },
          ],
          extras: [],
          note: null,
        },
      }),
    );
  });

  it('asks for something that arrived, and names an expiry not "MM/YY"', async () => {
    const user = setup();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    const [expiry] = within(drawer).getAllByTestId(`${D}-lines-expiry`);
    if (!expiry) throw new Error('expected an expiry cell');
    await user.type(expiry, '13/27');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Enter the expiry as MM/YY');

    for (const toggle of within(drawer).getAllByTestId(`${D}-lines-arrived`)) {
      await user.click(toggle);
    }
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenLastCalledWith('Tick what arrived');
  });

  it('adds an unexpected item — medicine, count, rate, batch, expiry — into stock and onto the bill', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(
      <ReceiveGoodsDrawer open order={ORDER} onClose={onClose} openChild={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    const table = within(drawer).getByTestId(`${D}-lines-table`);
    // The design's columns until an unexpected line comes: no Rate, no ×.
    expect(within(table).queryByRole('columnheader', { name: 'Rate' })).toBeNull();
    expect(within(drawer).queryByTestId(`${D}-lines-remove`)).not.toBeInTheDocument();

    await user.click(within(drawer).getByTestId(`${D}-lines-add`));
    expect(within(drawer).getByTestId(`${D}-lines-add`)).toHaveTextContent(
      'Add unexpected item',
    );
    expect(within(drawer).getAllByTestId(`${D}-lines-row`)).toHaveLength(3);
    expect(within(table).getByRole('columnheader', { name: 'Rate' })).toBeInTheDocument();
    expect(within(drawer).getAllByTestId(`${D}-lines-remove`)).toHaveLength(1);

    // Azelan from K R Medical Agency's price list: its ₹190 fills the rate.
    await user.click(within(drawer).getByTestId(`${D}-lines-medicine`));
    await user.click(
      await screen.findByTestId(`${D}-lines-medicine-option-${AZELAN_ID}`),
    );
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent('₹4,426');
    const qty = within(drawer).getAllByTestId(`${D}-lines-qty`).at(-1) as HTMLElement;
    await user.clear(qty);
    await user.type(qty, '2');
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent('₹4,616');
    // The chips follow the lines, the unexpected one included.
    expect(within(drawer).getByTestId(`${D}-badges`)).toHaveTextContent(
      'K R Medical Agency3 items₹4,616',
    );
    expect(await axeForDialog(drawer)).toHaveNoViolations();

    // Nothing on the order came; Azelan did, in batch AZ900.
    const [first, second] = within(drawer).getAllByTestId(`${D}-lines-arrived`);
    if (!(first && second)) throw new Error('expected the ordered lines');
    await user.click(first);
    await user.click(second);
    const batches = within(drawer).getAllByTestId(`${D}-lines-batch`);
    const expiries = within(drawer).getAllByTestId(`${D}-lines-expiry`);
    await user.type(batches[2] as HTMLElement, 'AZ900');
    await user.type(expiries[2] as HTMLElement, '06/28');

    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // The unexpected line goes as an extra, without an id (MD26) — rupees.
    expect(receivePurchaseOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          extras: [
            {
              medicineId: AZELAN_ID,
              qty: 2,
              free: 0,
              rate: 190,
              mrp: 650,
              batchNo: 'AZ900',
              expiry: '06/28',
            },
          ],
        }),
      }),
    );
  });

  it('asks for an unexpected line’s count and rate, and drops it with its ×', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-lines-add`));
    await user.click(within(drawer).getByTestId(`${D}-lines-medicine`));
    await user.click(
      await screen.findByTestId(`${D}-lines-medicine-option-${AZELAN_ID}`),
    );
    for (const expiry of within(drawer).getAllByTestId(`${D}-lines-expiry`)) {
      await user.type(expiry, '12/27');
    }

    await user.clear(
      within(drawer).getAllByTestId(`${D}-lines-qty`).at(-1) as HTMLElement,
    );
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenLastCalledWith('Enter a quantity');

    await user.type(
      within(drawer).getAllByTestId(`${D}-lines-qty`).at(-1) as HTMLElement,
      '1',
    );
    await user.clear(within(drawer).getByTestId(`${D}-lines-rate`));
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenLastCalledWith(
      'Enter the rate for Azelan 20% Cream',
    );
    expect(onClose).not.toHaveBeenCalled();

    // × drops the line, and the Rate column with it.
    await user.click(within(drawer).getByTestId(`${D}-lines-remove`));
    expect(within(drawer).getAllByTestId(`${D}-lines-row`)).toHaveLength(2);
    expect(
      within(within(drawer).getByTestId(`${D}-lines-table`)).queryByRole('columnheader', {
        name: 'Rate',
      }),
    ).toBeNull();
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(receivePurchaseOrder).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ extras: [] }) }),
    );
  });

  it('names an unexpected line’s figures on a phone, where the header row is gone', async () => {
    viewport.tier = 'phone';
    const user = setup();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-lines-add`));
    const [, , added] = within(drawer).getAllByTestId(`${D}-lines-row`);
    const row = within(added as HTMLElement);
    for (const name of ['Qty', 'Free', 'Rate']) {
      // A visible caption, and the same name on the field itself.
      expect(row.getByText(name)).toBeVisible();
      expect(row.getByRole('textbox', { name })).toBeInTheDocument();
    }
    expect(row.getByRole('textbox', { name: 'Qty' })).toHaveClass('max-md:w-14');
    // An ordered line takes the packs that came under the same captions, and says what was ordered.
    const [ordered] = within(drawer).getAllByTestId(`${D}-lines-row`);
    expect(within(ordered as HTMLElement).getByText('Ordered 10 + 2 free')).toBeVisible();
    expect(await axeForDialog(drawer)).toHaveNoViolations();
    viewport.tier = 'desktop';
  });

  it('asks before a typed batch is lost, on every exit — the MRP it prefills is no edit (bug 61)', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const [mrp] = within(drawer).getAllByTestId(`${D}-lines-mrp`);
    await waitFor(() => expect(mrp).toHaveValue('650'));
    const cancel = () => user.click(within(drawer).getByTestId(`${D}-dismiss`));
    await cancel();
    expect(onClose).toHaveBeenCalledTimes(1);

    const [batch] = within(drawer).getAllByTestId(`${D}-lines-batch`);
    if (!batch) throw new Error('expected a batch cell');
    await user.type(batch, 'B2');
    await expectAsksAndKeeps(user, cancel);
    await expectAsksAndKeeps(user, () => user.keyboard('{Escape}'));
    await expectAsksAndKeeps(user, () => user.click(screen.getByTestId(`${D}-close`)));
    expect(batch).toHaveValue('B2');
    expect(onClose).toHaveBeenCalledTimes(1);

    // Typed then cleared: as it opened, prefill and all.
    await user.clear(batch);
    await cancel();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('takes the year in full, pasted too, and saves the month it names (bug 87)', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const [first, second] = within(drawer).getAllByTestId(`${D}-lines-expiry`);
    if (!(first && second)) throw new Error('expected two expiry cells');
    await user.type(first, '06/2038');
    await user.tab();
    expect(first).toHaveValue('06/38');
    await user.click(second);
    await user.paste('2039-07');
    // Saved from inside the cell, before it is left.
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [call] = vi.mocked(receivePurchaseOrder).mock.calls;
    expect(call?.[0].input.lines.map((entry) => entry.expiry)).toEqual([
      '06/38',
      '07/39',
    ]);
  });

  it('a year it cannot be is refused, not cut to another one (bug 87)', async () => {
    const user = setup();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    const [first] = within(drawer).getAllByTestId(`${D}-lines-expiry`);
    if (!first) throw new Error('expected an expiry cell');
    await user.type(first, '06/2128');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(first).toHaveValue('06/2128');
    expect(notifyMock.warning).toHaveBeenLastCalledWith('Enter the expiry as MM/YY');
    expect(receivePurchaseOrder).not.toHaveBeenCalled();
  });

  it('asks "Is this right?" about a month already past, by medicine, before it saves (bug 87)', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const [first, second] = within(drawer).getAllByTestId(`${D}-lines-expiry`);
    if (!(first && second)) throw new Error('expected two expiry cells');
    await user.type(first, '06/2020');
    await user.type(second, '06/2038');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    const question = await screen.findByTestId('past-expiry-confirm');
    expect(question).toHaveTextContent('Is this right?');
    expect(withoutBidiMarks(question.textContent)).toContain(
      'Epriva Tab · expires 06/20',
    );
    expect(question).not.toHaveTextContent('Glycolac');
    expect(receivePurchaseOrder).not.toHaveBeenCalled();
    expect(await axeForDialog(question)).toHaveNoViolations();

    await user.click(screen.getByTestId('past-expiry-change'));
    await waitFor(() =>
      expect(screen.queryByTestId('past-expiry-confirm')).not.toBeInTheDocument(),
    );
    expect(first).toHaveValue('06/20');
    expect(onClose).not.toHaveBeenCalled();

    // A pack that did come expired: said so, it is saved — a failed save asks no second time.
    vi.mocked(receivePurchaseOrder).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    );
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await user.click(await screen.findByTestId('past-expiry-save'));
    await waitFor(() => expect(receivePurchaseOrder).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent('Retry save'),
    );
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(receivePurchaseOrder).toHaveBeenCalledTimes(2);
  });

  it('a delivery of free packs alone is received, for ₹0; none at all is asked for (bug 57)', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={ORDER} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const [, glycolac] = within(drawer).getAllByTestId(`${D}-lines-arrived`);
    if (!glycolac) throw new Error('expected two lines');
    await user.click(glycolac);
    const [qty] = within(drawer).getAllByTestId(`${D}-lines-qty`);
    const [free] = within(drawer).getAllByTestId(`${D}-lines-free`);
    const [expiry] = within(drawer).getAllByTestId(`${D}-lines-expiry`);
    if (!(qty && free && expiry)) throw new Error('expected the line’s cells');
    await user.clear(qty);
    await user.clear(free);
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenLastCalledWith('Enter how many packs came');
    expect(receivePurchaseOrder).not.toHaveBeenCalled();

    await user.type(free, '2');
    await user.type(expiry, '06/38');
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent('₹0');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(
      vi.mocked(receivePurchaseOrder).mock.calls[0]?.[0].input.lines[0],
    ).toMatchObject({ arrived: true, received: 0, receivedFree: 2, expiry: '06/38' });
  });

  it('names an unexpected line of more packs than a batch holds, free ones included (bug 58)', () => {
    const unexpected: ReceiveLineValues = {
      ...emptyUnexpectedLine(),
      medicineId: AZELAN_ID,
      rate: 100,
      qty: 9999,
    };
    expect(unexpectedProblems([unexpected]).packs).toEqual([]);
    expect(unexpectedProblems([{ ...unexpected, free: 1 }]).packs).toEqual([0]);
  });

  it('shimmers until the order is read', async () => {
    renderMedicalDrawer(<ReceiveGoodsDrawer open order={undefined} onClose={vi.fn()} />);
    expect(await screen.findByTestId(`${D}-skeleton`)).toBeInTheDocument();
  });
});
