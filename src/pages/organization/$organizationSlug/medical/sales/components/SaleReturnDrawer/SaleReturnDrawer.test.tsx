import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../shared/medical-records-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  returnSale: vi.fn(),
}));

import { HttpError } from '@/shared/errors/HttpError.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import { discardThrough, expectAsksAndKeeps } from '@/tests/utils/discard-prompt.ts';
import { paidSaleRow, TEST_SALE_ID } from '@/tests/utils/medical-doubles.ts';

import {
  renderMedicalDrawer,
  resetMedicalRoutes,
} from '../../../__tests__/integration/medical-test-router.tsx';
import type { SaleLine, SaleReturn, SaleRow } from '../../../shared/medical-contracts.ts';
import { returnSale } from '../../../shared/medical-records-api.ts';
import { SaleReturnDrawer } from './SaleReturnDrawer.tsx';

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

/** 10:00 on 10 Oct, clinic time. */
const NOW = new Date('2026-10-10T04:30:00Z');
const D = 'sale-return-drawer';
const ADMOSH_LINE = 'iitm_admosh0000000000000000';
const UNCAP_LINE = 'iitm_uncap00000000000000000';
const setup = () =>
  userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

/** A sold line as the API answers it. */
const line = (patch: Partial<SaleLine>): SaleLine => ({
  invoiceItemId: ADMOSH_LINE,
  medicineId: 'med_admosh000000000000000',
  name: 'Admosh Cream',
  qty: 1,
  batchNo: 'AD2511',
  expiry: '05/27',
  rate: 550,
  discountPct: 0,
  amount: 550,
  returnedQty: 0,
  ...patch,
});

/** Sale #983, paid ₹1,200: Admosh ₹550 + two Uncap at ₹325. */
const SALE = paidSaleRow({
  id: TEST_SALE_ID,
  seq: 983,
  bill: 1200,
  paid: 1200,
  lines: [
    line({}),
    line({
      invoiceItemId: UNCAP_LINE,
      medicineId: 'med_uncap0000000000000000',
      name: 'Uncap Gel',
      qty: 2,
      batchNo: 'UC2604',
      rate: 325,
      amount: 650,
    }),
  ],
});

/** The sale as the server answers the return: one more return on it. */
function answered(entry: Partial<SaleReturn>): SaleRow {
  return {
    ...SALE,
    status: 'returned',
    returns: [
      {
        id: 'msrt_back00000000000000000',
        reason: 'unused',
        refundMode: 'cash',
        note: null,
        amount: 1200,
        creditNoteId: 'icn_back00000000000000000',
        pendingCreditId: null,
        items: [{ invoiceItemId: ADMOSH_LINE, qty: 1, amount: 550, restocked: true }],
        returnedById: null,
        at: '2026-10-10T04:30:00.000Z',
        ...entry,
      },
    ],
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  signInTestMember();
});
afterEach(() => {
  vi.useRealTimers();
  resetMedicalRoutes();
  vi.mocked(returnSale).mockReset();
});

describe('SaleReturnDrawer (medical.md:283–295)', () => {
  it('asks what is coming back first, then refunds everything back: "₹1,200 refunded · stock added back"', async () => {
    const user = setup();
    const onClose = vi.fn();
    vi.mocked(returnSale).mockResolvedValue(answered({}));
    renderMedicalDrawer(<SaleReturnDrawer open sale={SALE} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-title`)).toHaveTextContent(
      'Return from patient',
    );
    expect(drawer).toHaveTextContent(
      `${fsi('Priya Shah')} · returned packs go back into their batch; damaged or reaction packs are written off`,
    );
    expect(within(drawer).getAllByTestId(`${D}-lines-row`)).toHaveLength(2);
    // A batch number always reads left to right.
    expect(within(drawer).getByText('AD2511')).toHaveAttribute('dir', 'ltr');

    // Nothing back yet: the save says what is missing.
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Enter what is being returned');
    expect(onClose).not.toHaveBeenCalled();

    await user.click(within(drawer).getByTestId(`${D}-quick-fill-everything`));
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent('Refund ₹1,200');
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent(
      'Unused · ₹1,200',
    );
    expect(await axeForDialog(drawer)).toHaveNoViolations();

    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(returnSale).toHaveBeenCalledWith({
      id: TEST_SALE_ID,
      input: {
        lines: [
          { invoiceItemId: ADMOSH_LINE, qty: 1 },
          { invoiceItemId: UNCAP_LINE, qty: 2 },
        ],
        reason: 'unused',
        mode: 'cash',
        note: null,
      },
      idempotencyKey: expect.any(String),
    });
    expect(notifyMock.success).toHaveBeenCalledWith('₹1,200 refunded · stock added back');
  });

  it('a damaged return kept as store credit (MD33): "₹325 kept as store credit · stock written off"', async () => {
    const user = setup();
    const onClose = vi.fn();
    vi.mocked(returnSale).mockResolvedValue(
      answered({
        reason: 'damaged',
        refundMode: 'credit',
        amount: 325,
        pendingCreditId: 'pcr_credit000000000000000',
        items: [{ invoiceItemId: UNCAP_LINE, qty: 1, amount: 325, restocked: false }],
      }),
    );
    renderMedicalDrawer(<SaleReturnDrawer open sale={SALE} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const [, uncap] = within(drawer).getAllByTestId(`${D}-lines-return-increase`);
    if (!uncap) throw new Error('expected the Uncap line');
    await user.click(uncap);

    await user.click(within(drawer).getByTestId(`${D}-step-reason-trigger`));
    await user.click(within(drawer).getByTestId(`${D}-reason-damaged`));
    const credit = within(drawer).getByTestId(`${D}-mode-credit`);
    expect(credit).toHaveTextContent('Store credit');
    await user.click(credit);
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent(
      'Damaged · ₹325',
    );
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent(
      'Keep ₹325 as store credit',
    );

    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(vi.mocked(returnSale).mock.calls[0]?.[0].input).toEqual({
      lines: [{ invoiceItemId: UNCAP_LINE, qty: 1 }],
      reason: 'damaged',
      mode: 'credit',
      note: null,
    });
    expect(notifyMock.success).toHaveBeenCalledWith(
      '₹325 kept as store credit · stock written off',
    );
  });

  it('a pack given free comes back alone: nothing to refund, no money in its words (bug 65)', async () => {
    const user = setup();
    const onClose = vi.fn();
    const FREE_LINE = 'iitm_facewash00000000000000';
    const sale: SaleRow = {
      ...SALE,
      lines: [
        ...SALE.lines,
        line({
          invoiceItemId: FREE_LINE,
          name: 'Face wash',
          discountPct: 100,
          amount: 0,
        }),
      ],
    };
    vi.mocked(returnSale).mockResolvedValue(
      answered({
        amount: 0,
        creditNoteId: null,
        items: [{ invoiceItemId: FREE_LINE, qty: 1, amount: 0, restocked: true }],
      }),
    );
    renderMedicalDrawer(<SaleReturnDrawer open sale={sale} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const add = within(drawer).getAllByTestId(`${D}-lines-return-increase`).at(-1);
    if (!add) throw new Error('expected the free line');
    await user.click(add);
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent(
      'Unused · Nothing to refund',
    );
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent(
      'Take back · nothing to refund',
    );
    await user.click(within(drawer).getByTestId(`${D}-step-reason-trigger`));
    expect(within(drawer).getByTestId(`${D}-nothing-to-refund`)).toBeInTheDocument();
    expect(within(drawer).queryByTestId(`${D}-mode-cash`)).not.toBeInTheDocument();
    expect(await axeForDialog(drawer)).toHaveNoViolations();

    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(vi.mocked(returnSale).mock.calls[0]?.[0].input).toMatchObject({
      lines: [{ invoiceItemId: FREE_LINE, qty: 1 }],
      mode: 'cash',
    });
    expect(notifyMock.success).toHaveBeenCalledWith(
      'Stock added back · nothing to refund',
    );
  });

  it('the last pack shows the paise that are left (bug 53)', async () => {
    const user = setup();
    // Two packs for ₹60.03; the first gave back ₹30.02.
    const sale: SaleRow = {
      ...SALE,
      lines: [line({ qty: 2, amount: 60.03, returnedQty: 1 })],
      returns: answered({
        amount: 30.02,
        items: [{ invoiceItemId: ADMOSH_LINE, qty: 1, amount: 30.02, restocked: true }],
      }).returns,
    };
    renderMedicalDrawer(<SaleReturnDrawer open sale={sale} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-quick-fill-everything`));
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent('Refund ₹30.01');
  });

  it('a sale still owing takes no return: "collect first" (409 sale_not_paid, MD24)', async () => {
    const user = setup();
    const onClose = vi.fn();
    vi.mocked(returnSale).mockRejectedValue(
      new HttpError('refused', 409, '/app/medical-sales', 'POST', {
        error: { reason: 'sale_not_paid', detail: 'The sale is not paid in full' },
      }),
    );
    renderMedicalDrawer(<SaleReturnDrawer open sale={SALE} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-quick-fill-everything`));
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'Collect the full bill first · only a sale paid in full takes a return',
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks before what is coming back is lost; untouched, it closes at once (bug 61)', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<SaleReturnDrawer open sale={SALE} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const cancel = () => user.click(within(drawer).getByTestId(`${D}-dismiss`));
    await cancel();
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(within(drawer).getByTestId(`${D}-quick-fill-everything`));
    await expectAsksAndKeeps(user, cancel);
    expect(onClose).toHaveBeenCalledTimes(1);
    await discardThrough(user, cancel);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  });

  it('opens read-only for a member who gives no money back, and shimmers until the sale is read', async () => {
    const view = renderMedicalDrawer(
      <SaleReturnDrawer open sale={SALE} onClose={vi.fn()} />,
      { role: 'pharmacist' },
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).queryByTestId(`${D}-save`)).not.toBeInTheDocument();
    view.unmount();
    renderMedicalDrawer(<SaleReturnDrawer open sale={undefined} onClose={vi.fn()} />);
    expect(await screen.findByTestId(`${D}-skeleton`)).toBeInTheDocument();
  });
});
