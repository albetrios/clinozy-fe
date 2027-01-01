import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../shared/medical-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPurchaseOrderSheet: vi.fn(),
}));
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import { purchaseOrderRow } from '@/tests/utils/medical-doubles.ts';

import {
  renderMedicalDrawer,
  resetMedicalRoutes,
} from '../../../__tests__/integration/medical-test-router.tsx';
import { fetchPurchaseOrderSheet } from '../../../shared/medical-api.ts';
import { PurchaseOrderView } from './PurchaseOrderView.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const { notifyMock, printMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
  printMock: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: notifyMock,
  TOAST_DURATION_MS: { default: 5200, error: 9000, undo: 10_000 },
}));
vi.mock('@/shared/components/PrintTemplate/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  printDocument: printMock,
}));

const D = 'purchase-order-view-drawer';
const setup = () =>
  userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

/** PO #431, received: ₹4,236 from Ankur Pharma, ₹827 still due. */
const RECEIVED = purchaseOrderRow();

/** PO #428, paid: ₹1,200 paid of ₹1,296, the rest set off by a supplier credit. */
const PAID = purchaseOrderRow({
  id: 'mpo_order4280000000000000',
  seq: 428,
  stage: 'paid',
  supplier: {
    id: 'sup_akshar000000000000000',
    name: 'Akshar Medicines',
    phone: '+919876500033',
    gstNumber: null,
  },
  total: 1296,
  paid: 1200,
  credited: 96,
  due: 0,
  paymentStatus: 'paid',
});

beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of [...Object.values(notifyMock), printMock]) fn.mockReset();
  signInTestMember();
  vi.mocked(fetchPurchaseOrderSheet).mockResolvedValue({
    order: PAID,
    organization: {
      name: 'Cresence Skin Clinic',
      specialties: ['skin'],
      currency: 'INR',
    },
    branch: { phone: '+919812300044', gstNumber: '24AAACC1234F1Z5' },
  });
});
afterEach(() => resetMedicalRoutes());

describe('PurchaseOrderView (medical.md:333–334)', () => {
  it('a received order: locked lines, "Payable ₹827" and "Pay ₹827" (Q-M1) — the server’s due', async () => {
    const user = setup();
    const onPay = vi.fn();
    const order = RECEIVED;
    renderMedicalDrawer(
      <PurchaseOrderView open order={order} onClose={vi.fn()} onPay={onPay} />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-title`)).toHaveTextContent('Purchase order');
    expect(drawer).toHaveTextContent(
      `${fsi('Ankur Pharma')} · received, stock added · items locked`,
    );
    expect(within(drawer).getByTestId(`${D}-bill-no`)).toHaveTextContent('T-82370');
    const [line] = within(drawer).getAllByTestId(`${D}-lines-row`);
    expect(within(drawer).getAllByTestId(`${D}-lines-row`)).toHaveLength(1);
    // The line's rate and amount as the API reads them, rupees.
    expect(line).toHaveTextContent('Azelaic gel 15g');
    expect(line).toHaveTextContent('₹423.60');
    expect(line).toHaveTextContent('₹4,236');
    // Its GST rate, and the order's taxable and GST totals (feat-purchase-line-gst A-4).
    expect(line).toHaveTextContent('12%');
    expect(within(drawer).getByTestId(`${D}-gst-totals`)).toHaveTextContent(
      'Taxable ₹3,782.14 · GST ₹453.86',
    );
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent('Payable ₹827');
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent('Pay ₹827');
    expect(within(drawer).getByTestId(`${D}-dismiss`)).toHaveTextContent('Close');
    expect(await axeForDialog(drawer)).toHaveNoViolations();
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ id: order.id }));
  });

  it('marks a line that came short and counts the short lines (feat-short-delivery A-6)', async () => {
    const [item] = RECEIVED.lines;
    const order = {
      ...RECEIVED,
      shortCount: 1,
      lines: [{ ...(item as NonNullable<typeof item>), receivedQty: 8, short: true }],
    };
    renderMedicalDrawer(<PurchaseOrderView open order={order} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    const [line] = within(drawer).getAllByTestId(`${D}-lines-row`);
    expect(line).toHaveTextContent('Short · 8 of 10');
    expect(within(drawer).getByTestId(`${D}-short-count`)).toHaveTextContent(
      'Lines that came short: 1',
    );
  });

  it('shows no short marks on an order that came in full', async () => {
    renderMedicalDrawer(<PurchaseOrderView open order={RECEIVED} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    expect(drawer).not.toHaveTextContent('Short ·');
    expect(within(drawer).queryByTestId(`${D}-short-count`)).toBeNull();
  });

  it('a paid order is locked with what was paid, and offers no payment', async () => {
    const order = PAID;
    const onPay = vi.fn();
    const view = renderMedicalDrawer(
      <PurchaseOrderView open order={order} onClose={vi.fn()} onPay={onPay} />,
    );
    let drawer = await screen.findByTestId(D);
    expect(drawer).toHaveTextContent(`${fsi('Akshar Medicines')} · paid, locked`);
    // ₹1,200 paid and ₹96 set off by the supplier's credits — Paid, nothing owed (H:5421, MD11).
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent(
      'Paid ₹1,200 + ₹96 in supplier credits',
    );
    // Its primary is Print (Q-M7), never Pay.
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent('Print');
    expect(onPay).not.toHaveBeenCalled();
    view.unmount();

    renderMedicalDrawer(
      <PurchaseOrderView
        open
        order={{ ...order, paid: order.total }}
        onClose={vi.fn()}
      />,
    );
    drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent('Paid ₹1,296');
  });

  it('a delivery of free packs alone reads ₹0, with nothing to pay (bug 57)', async () => {
    renderMedicalDrawer(
      <PurchaseOrderView
        open
        order={purchaseOrderRow({
          stage: 'paid',
          apiStage: 'received',
          total: 0,
          paid: 0,
          due: 0,
          paymentStatus: 'paid',
        })}
        onClose={vi.fn()}
        onPay={vi.fn()}
      />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent('Paid ₹0');
    expect(
      within(drawer).queryByRole('button', { name: /^Pay/ }),
    ).not.toBeInTheDocument();
    expect(within(drawer).getByTestId(`${D}-save`)).toHaveTextContent('Print');
  });

  it('a paid order short of its total, with no credits, says what was paid of what', async () => {
    renderMedicalDrawer(
      <PurchaseOrderView open order={{ ...PAID, credited: 0 }} onClose={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent(
      'Paid ₹1,200 of ₹1,296',
    );
  });

  it('prints a paid order’s A4 purchase order (Q-M7); a failed read is told', async () => {
    const user = setup();
    const order = PAID;
    const view = renderMedicalDrawer(
      <PurchaseOrderView open order={order} onClose={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    view.unmount();

    // The sheet it prints: the order, its supplier, the clinic's footer.
    const [[sheet]] = printMock.mock.calls as [[ReactElement]];
    render(sheet);
    expect(screen.getByTestId('purchase-order-print')).toHaveTextContent('PO #428');
    expect(screen.getByTestId('purchase-order-print')).toHaveTextContent(
      'Akshar Medicines',
    );
    expect(screen.getByTestId('print-footer')).toHaveTextContent('Purchase order from');
    expect(fetchPurchaseOrderSheet).toHaveBeenCalledWith(order.id);

    // An order the server no longer has: the read's failure is a toast.
    vi.mocked(fetchPurchaseOrderSheet).mockRejectedValueOnce(new Error('not found'));
    renderMedicalDrawer(
      <PurchaseOrderView
        open
        order={{ ...order, id: 'mpo_gone00000000000000000' }}
        onClose={vi.fn()}
      />,
    );
    await user.click(within(await screen.findByTestId(D)).getByTestId(`${D}-save`));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(printMock).toHaveBeenCalledTimes(1);
  });

  describe('goods that never came (bug 212) and the short note’s ink (bug 214)', () => {
    const [base] = RECEIVED.lines;
    const lineOf = (overrides: Partial<NonNullable<typeof base>>) => ({
      ...(base as NonNullable<typeof base>),
      ...overrides,
    });
    /**
     * The user's PO #6, paid: Adaferin 10 @ ₹100 came 6 (the server's amount ₹600), Candid
     * 10 + 2 free @ ₹150 never came (the server keeps its ordered ₹1,500), Cetaphil 5 @ ₹200
     * all came. The server's total is what came: ₹1,600 — ₹904 paid and ₹696 in credits.
     */
    const SIX = purchaseOrderRow({
      id: 'mpo_order6000000000000000',
      seq: 6,
      stage: 'paid',
      note: 'Candid to follow next week — supplier promised by Monday',
      lines: [
        lineOf({
          id: 'mpi_adaferin0000000000000',
          lineNo: 1,
          medicineName: 'Adaferin',
          qty: 10,
          free: 0,
          rate: 100,
          amount: 600,
          receivedQty: 6,
          receivedFree: 0,
          short: true,
        }),
        lineOf({
          id: 'mpi_candid00000000000000',
          lineNo: 2,
          medicineName: 'Candid',
          qty: 10,
          free: 2,
          rate: 150,
          amount: 1500,
          received: false,
          receivedQty: null,
          receivedFree: null,
          short: false,
          batchNo: null,
          expiry: null,
        }),
        lineOf({
          id: 'mpi_cetaphil000000000000',
          lineNo: 3,
          medicineName: 'Cetaphil',
          qty: 5,
          free: 0,
          rate: 200,
          amount: 1000,
          receivedQty: 5,
          receivedFree: 0,
          short: false,
        }),
      ],
      itemCount: 3,
      shortCount: 1,
      freeCount: 2,
      total: 1600,
      paid: 904,
      credited: 696,
      due: 0,
      paymentStatus: 'paid',
    });

    it('marks a line that never came "Did not arrive" at ₹0 — its lines add up to the server’s total', async () => {
      renderMedicalDrawer(<PurchaseOrderView open order={SIX} onClose={vi.fn()} />);
      const drawer = await screen.findByTestId(D);
      const [adaferin, candid, cetaphil] = within(drawer).getAllByTestId(
        `${D}-lines-row`,
      );
      expect(candid).toHaveTextContent('Did not arrive');
      expect(candid).toHaveTextContent('₹0');
      expect(candid).not.toHaveTextContent('₹1,500');
      expect(adaferin).toHaveTextContent('Short · 6 of 10');
      expect(adaferin).toHaveTextContent('₹600');
      expect(adaferin).not.toHaveTextContent('Did not arrive');
      expect(cetaphil).toHaveTextContent('₹1,000');
      expect(cetaphil).not.toHaveTextContent('Did not arrive');
      // ₹600 + ₹0 + ₹1,000 = the server's ₹1,600.
      expect(drawer).toHaveTextContent('₹1,600');
      expect(within(drawer).getByTestId(`${D}-short-count`)).toHaveTextContent(
        'Lines that came short: 1',
      );
    });

    it('reads missing free packs as "free 0 of 2", never "Short · 10 of 10"', async () => {
      const order = {
        ...RECEIVED,
        shortCount: 1,
        lines: [lineOf({ free: 2, receivedQty: 10, receivedFree: 0, short: true })],
      };
      const view = renderMedicalDrawer(
        <PurchaseOrderView open order={order} onClose={vi.fn()} />,
      );
      const drawer = await screen.findByTestId(D);
      const [line] = within(drawer).getAllByTestId(`${D}-lines-row`);
      expect(line).toHaveTextContent('free 0 of 2');
      expect(line).not.toHaveTextContent('Short · 10 of 10');
      view.unmount();

      // Both short: the packs and the free packs.
      const both = {
        ...order,
        lines: [lineOf({ free: 2, receivedQty: 8, receivedFree: 1, short: true })],
      };
      renderMedicalDrawer(<PurchaseOrderView open order={both} onClose={vi.fn()} />);
      const [bothLine] = within(await screen.findByTestId(D)).getAllByTestId(
        `${D}-lines-row`,
      );
      expect(bothLine).toHaveTextContent('Short · 8 of 10 · free 1 of 2');
    });

    it('writes the short notes in the warning ink, never the pale warning fill', async () => {
      renderMedicalDrawer(<PurchaseOrderView open order={SIX} onClose={vi.fn()} />);
      const drawer = await screen.findByTestId(D);
      const [adaferin, candid] = within(drawer).getAllByTestId(`${D}-lines-row`);
      for (const note of [
        within(adaferin as HTMLElement).getByTestId(/-short$/),
        within(candid as HTMLElement).getByTestId(/-not-arrived$/),
        within(drawer).getByTestId(`${D}-short-count`),
      ]) {
        expect(note).toHaveClass('text-warning-foreground');
        expect(note).not.toHaveClass('text-warning');
      }
    });

    it('prints a line with no received flag as came, as the screen and the total read it', async () => {
      const user = setup();
      const unflagged = {
        ...SIX,
        lines: SIX.lines.map((line) =>
          line.medicineName === 'Cetaphil' ? { ...line, received: null } : line,
        ),
      };
      vi.mocked(fetchPurchaseOrderSheet).mockResolvedValue({
        order: unflagged,
        organization: {
          name: 'Cresence Skin Clinic',
          specialties: ['skin'],
          currency: 'INR',
        },
        branch: { phone: '+919812300044', gstNumber: '24AAACC1234F1Z5' },
      });
      const view = renderMedicalDrawer(
        <PurchaseOrderView open order={unflagged} onClose={vi.fn()} />,
      );
      await user.click(within(await screen.findByTestId(D)).getByTestId(`${D}-save`));
      await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
      view.unmount();
      const [[sheet]] = printMock.mock.calls as [[ReactElement]];
      render(sheet);
      const cetaphil = within(screen.getByTestId('purchase-order-print-items'))
        .getAllByRole('row')
        .find((row) => row.textContent?.startsWith('Cetaphil'));
      expect(cetaphil).toHaveTextContent('₹1,000.00');
      expect(cetaphil).not.toHaveTextContent('Did not arrive');
    });

    it('prints what came and adds up only that — the server’s total — with the order’s note', async () => {
      const user = setup();
      vi.mocked(fetchPurchaseOrderSheet).mockResolvedValue({
        order: SIX,
        organization: {
          name: 'Cresence Skin Clinic',
          specialties: ['skin'],
          currency: 'INR',
        },
        branch: { phone: '+919812300044', gstNumber: '24AAACC1234F1Z5' },
      });
      const view = renderMedicalDrawer(
        <PurchaseOrderView open order={SIX} onClose={vi.fn()} />,
      );
      await user.click(within(await screen.findByTestId(D)).getByTestId(`${D}-save`));
      await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
      view.unmount();
      const [[sheet]] = printMock.mock.calls as [[ReactElement]];
      render(sheet);
      const rows = within(screen.getByTestId('purchase-order-print-items'))
        .getAllByRole('row')
        .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
      expect(rows.slice(1)).toEqual([
        ['Adaferin', '026-312', '12/27', '6', '0', '₹100.00', '₹600.00'],
        ['CandidDid not arrive', '—', '—', '0', '0', '₹150.00', '₹0.00'],
        ['Cetaphil', '026-312', '12/27', '5', '0', '₹200.00', '₹1,000.00'],
        ['', '11', '0', '', '₹1,600.00'],
      ]);
      const summary = within(screen.getByTestId('purchase-order-print-summary'));
      const figure = (label: string) => summary.getByText(label).nextElementSibling;
      expect(figure('Total Amount:')).toHaveTextContent('₹1,600.00');
      expect(figure('Paid:')).toHaveTextContent('₹904.00');
      expect(figure('Supplier credits:')).toHaveTextContent('₹696.00');
      expect(figure('Balance Due:')).toHaveTextContent('₹0.00');
      expect(screen.getByTestId('purchase-order-print')).toHaveTextContent(
        'Candid to follow next week — supplier promised by Monday',
      );
      expect(screen.queryByText('No additional notes')).toBeNull();
    });
  });

  it('offers no payment to a member who cannot pay, and shimmers until read', async () => {
    const order = RECEIVED;
    const view = renderMedicalDrawer(
      <PurchaseOrderView open order={order} onClose={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).queryByTestId(`${D}-save`)).not.toBeInTheDocument();
    view.unmount();
    renderMedicalDrawer(<PurchaseOrderView open order={undefined} onClose={vi.fn()} />);
    expect(await screen.findByTestId(`${D}-skeleton`)).toBeInTheDocument();
  });
});
