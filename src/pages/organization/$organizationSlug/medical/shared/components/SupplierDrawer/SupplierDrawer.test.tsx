import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../medical-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchSupplier: vi.fn(),
  fetchSupplierAccount: vi.fn(),
  fetchAllManufacturers: vi.fn(),
  fetchAllSuppliers: vi.fn(),
  fetchAllMedicalReps: vi.fn(),
}));
vi.mock('../../medical-records-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSupplier: vi.fn(),
  updateSupplier: vi.fn(),
}));
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import {
  useOrganizationId,
  useOrganizationStore,
} from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { lri } from '@/tests/utils/bidi-marks.ts';
import {
  manufacturerRow,
  supplierRow,
  TEST_MAKER_ID,
  TEST_PURCHASE_ORDER_ID,
  TEST_SUPPLIER_CREDIT_ID,
} from '@/tests/utils/medical-doubles.ts';

import {
  renderMedicalDrawer,
  resetMedicalRoutes,
} from '../../../__tests__/integration/medical-test-router.tsx';
import {
  pressToastAction,
  staleRefusal,
} from '../../../__tests__/integration/stale-save-doubles.ts';
import {
  fetchAllManufacturers,
  fetchAllMedicalReps,
  fetchAllSuppliers,
  fetchSupplier,
  fetchSupplierAccount,
  medicalQueryKeys,
} from '../../medical-api.ts';
import { createSupplier, updateSupplier } from '../../medical-records-api.ts';
import { SupplierDrawer } from './SupplierDrawer.tsx';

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

const D = 'supplier-drawer';
const setup = () =>
  userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

/** NH Pharma, owed nothing — one paid order. */
const PAID_UP = supplierRow({
  id: 'sup_nhpharma0000000000000',
  name: 'NH Pharma',
  payable: 0,
  ageingDays: null,
  orderCount: 1,
  orderTotal: 1200,
});

/** The drawer as Medical › Suppliers opens it: on the supplier's own read. */
function OpenedSupplier({ id, onClose }: { id: string; onClose: () => void }) {
  const organizationId = useOrganizationId();
  const { data } = useQuery({
    queryKey: medicalQueryKeys.supplier(organizationId, id),
    queryFn: () => fetchSupplier(id),
    staleTime: Infinity,
  });
  return <SupplierDrawer mode="edit" supplier={data} open onClose={onClose} />;
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  signInTestMember();
  vi.mocked(fetchAllManufacturers).mockResolvedValue([manufacturerRow()]);
  vi.mocked(fetchAllSuppliers).mockResolvedValue([]);
  vi.mocked(fetchAllMedicalReps).mockResolvedValue([]);
  vi.mocked(fetchSupplierAccount).mockResolvedValue([]);
});
afterEach(() => {
  resetMedicalRoutes();
  useOrganizationStore.getState().clearOrganization();
});

describe('SupplierDrawer (medical.md:190–206)', () => {
  it('refuses a short mobile, then adds the supplier with its makers', async () => {
    const user = setup();
    const onClose = vi.fn();
    vi.mocked(createSupplier).mockResolvedValue(supplierRow({ name: 'Om Pharma' }));
    renderMedicalDrawer(
      <SupplierDrawer
        mode="create"
        prefill={{ name: 'Om Pharma', manufacturerIds: [TEST_MAKER_ID] }}
        open
        onClose={onClose}
      />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-title`)).toHaveTextContent('New supplier');
    expect(within(drawer).getByTestId(`${D}-name`)).toHaveValue('Om Pharma');
    // No Account and no Quick fill on a new supplier.
    expect(within(drawer).queryByTestId(`${D}-step-account`)).not.toBeInTheDocument();
    expect(within(drawer).queryByTestId(`${D}-quick-fill`)).not.toBeInTheDocument();

    await user.type(within(drawer).getByTestId(`${D}-phone`), '98765');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Enter a 10-digit mobile');
    expect(createSupplier).not.toHaveBeenCalled();

    await user.type(within(drawer).getByTestId(`${D}-phone`), '43210');
    await user.type(within(drawer).getByTestId(`${D}-gst`), '24AAACO1234A1Z5');
    expect(await axeForDialog(drawer)).toHaveNoViolations();
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(notifyMock.success).toHaveBeenCalledWith('Supplier saved');
    expect(createSupplier).toHaveBeenCalledWith({
      input: {
        name: 'Om Pharma',
        phone: '+919876543210',
        gstNumber: '24AAACO1234A1Z5',
        email: null,
        address: null,
        manufacturerIds: [TEST_MAKER_ID],
      },
      idempotencyKey: expect.any(String),
    });
  });

  // QA-03 (same pattern): the Supplier step read "Complete" over a phone the save refuses.
  it('flags the Supplier step once left with a phone the save would refuse — never done', async () => {
    const user = setup();
    renderMedicalDrawer(
      <SupplierDrawer
        mode="create"
        prefill={{ name: 'Om Pharma' }}
        open
        onClose={vi.fn()}
      />,
    );
    const drawer = await screen.findByTestId(D);
    await user.type(within(drawer).getByTestId(`${D}-phone`), '98765');
    await user.click(within(drawer).getByTestId(`${D}-step-distributes-trigger`));
    expect(within(drawer).getByTestId(`${D}-step-supplier`)).toHaveAttribute(
      'data-status',
      'missing',
    );
    expect(within(drawer).getByTestId(`${D}-step-supplier-trigger`)).toHaveTextContent(
      'Enter a 10-digit mobile',
    );
    expect(createSupplier).not.toHaveBeenCalled();
  });

  it('an Account that cannot be read says why in its rows’ place; "Try again" lists it', async () => {
    const user = setup();
    vi.mocked(fetchSupplierAccount).mockRejectedValueOnce(new Error('offline'));
    renderMedicalDrawer(
      <SupplierDrawer mode="edit" supplier={supplierRow()} open onClose={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-step-account-trigger`));
    const failure = await within(drawer).findByTestId('retry-error');
    expect(failure).toHaveTextContent('Could not load data.');
    expect(within(drawer).queryByTestId(`${D}-account`)).not.toBeInTheDocument();
    vi.mocked(fetchSupplierAccount).mockResolvedValue([]);
    await user.click(within(failure).getByRole('button', { name: 'Try again' }));
    expect(await within(drawer).findByTestId(`${D}-account`)).toBeInTheDocument();
  });

  it('editing shows what is owed, the orders and the Account rows, offers a new order and Pay', async () => {
    const user = setup();
    const onNewOrder = vi.fn();
    const onPay = vi.fn();
    const supplier = supplierRow();
    vi.mocked(fetchSupplierAccount).mockResolvedValue([
      {
        kind: 'order',
        id: TEST_PURCHASE_ORDER_ID,
        seq: 431,
        billNo: 'T-82370',
        date: '2026-10-05',
        stage: 'received',
        amount: 4236,
        due: 827,
      },
      {
        kind: 'credit',
        id: TEST_SUPPLIER_CREDIT_ID,
        batchNo: '026-312',
        date: '2026-10-04',
        amount: 840,
        status: 'open',
        left: 840,
      },
    ]);
    renderMedicalDrawer(
      <SupplierDrawer
        mode="edit"
        supplier={supplier}
        open
        onClose={vi.fn()}
        onNewOrder={onNewOrder}
        onPay={onPay}
      />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-title`)).toHaveTextContent('Edit supplier');
    // Owed money: no Delete.
    expect(within(drawer).queryByTestId(`${D}-delete`)).not.toBeInTheDocument();

    await user.click(within(drawer).getByTestId(`${D}-step-account-trigger`));
    expect(within(drawer).getByTestId(`${D}-payable`)).toHaveTextContent('₹827 · 5 days');
    expect(within(drawer).getByTestId(`${D}-orders`)).toHaveTextContent(
      '2 orders · ₹4,236',
    );
    await waitFor(() =>
      expect(within(drawer).getAllByTestId(`${D}-account-row`)).toHaveLength(2),
    );
    expect(fetchSupplierAccount).toHaveBeenCalledWith(supplier.id);
    const account = within(drawer).getByTestId(`${D}-account`);
    expect(account).toHaveTextContent('PO #431');
    expect(account).toHaveTextContent('₹827 due');
    expect(account).toHaveTextContent(`Credit · ${lri('026-312')}`);

    await user.click(within(drawer).getByTestId(`${D}-quick-fill-new-order`));
    expect(onNewOrder).toHaveBeenCalledWith(supplier.id);
    await user.click(within(drawer).getByTestId(`${D}-quick-fill-pay`));
    expect(onPay).toHaveBeenCalledWith(supplier);
  });

  it('an Account credit reads "Open" unused, "₹X left" part-used, "Adjusted" used up', async () => {
    const user = setup();
    const credit = (
      id: string,
      batchNo: string,
      rest: { status: 'open' | 'adjusted'; left: number },
    ) => ({
      kind: 'credit' as const,
      id,
      batchNo,
      date: '2026-10-04',
      amount: 840,
      ...rest,
    });
    vi.mocked(fetchSupplierAccount).mockResolvedValue([
      credit('scr_unused000000000000000', '026-301', { status: 'open', left: 840 }),
      credit('scr_halfused0000000000000', '026-302', { status: 'open', left: 420 }),
      credit('scr_usedup000000000000000', '026-303', { status: 'adjusted', left: 0 }),
      // An answer still "open" with nothing left reads as used up, never "₹0 left".
      credit('scr_emptyopen000000000000', '026-304', { status: 'open', left: 0 }),
    ]);
    renderMedicalDrawer(
      <SupplierDrawer mode="edit" supplier={supplierRow()} open onClose={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-step-account-trigger`));
    await waitFor(() =>
      expect(within(drawer).getAllByTestId(`${D}-account-row`)).toHaveLength(4),
    );
    const [unused, halfUsed, usedUp, emptyOpen] = within(drawer).getAllByTestId(
      `${D}-account-row`,
    );
    expect(unused).toHaveTextContent('Open');
    expect(unused).not.toHaveTextContent('Adjusted');
    expect(halfUsed).toHaveTextContent('₹420 left');
    expect(halfUsed).not.toHaveTextContent('Adjusted');
    expect(usedUp).toHaveTextContent('Adjusted');
    expect(usedUp).not.toHaveTextContent('left');
    expect(emptyOpen).toHaveTextContent('Adjusted');
    expect(emptyOpen).not.toHaveTextContent('left');
    // A narrow column: the balance takes a second line, never an ellipsis
    const balance = within(halfUsed).getByText('₹420 left');
    expect(balance).not.toHaveClass('truncate');
    expect(balance).toHaveClass('[overflow-wrap:anywhere]');
  });

  it('saves only what changed, against the record it read', async () => {
    const user = setup();
    const onClose = vi.fn();
    vi.mocked(updateSupplier).mockResolvedValue(PAID_UP);
    renderMedicalDrawer(
      <SupplierDrawer mode="edit" supplier={PAID_UP} open onClose={onClose} />,
    );
    const drawer = await screen.findByTestId(D);
    const gst = within(drawer).getByTestId(`${D}-gst`);
    await user.clear(gst);
    await user.type(gst, '24AAACN0000A1Z5');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updateSupplier).toHaveBeenCalledWith({
      record: PAID_UP,
      input: expect.objectContaining({ gstNumber: '24AAACN0000A1Z5' }),
      idempotencyKey: expect.any(String),
    });
  });

  it('a stale save offers Reload: the supplier as saved shows, and the next save is guarded by it', async () => {
    const user = setup();
    const onClose = vi.fn();
    const fresh = supplierRow({
      ...PAID_UP,
      gstNumber: '24AAACN1111A1Z5',
      payable: 500,
      ageingDays: 1,
      updatedAt: '2026-10-10T07:30:00.000Z',
    });
    vi.mocked(fetchSupplier).mockResolvedValueOnce(PAID_UP);
    vi.mocked(fetchSupplier).mockResolvedValue(fresh);
    vi.mocked(updateSupplier).mockRejectedValueOnce(staleRefusal());
    vi.mocked(updateSupplier).mockResolvedValueOnce(fresh);
    renderMedicalDrawer(<OpenedSupplier id={PAID_UP.id} onClose={onClose} />);
    // Past the skeleton, which is a drawer of its own.
    const name = await screen.findByTestId(`${D}-name`);
    const drawer = screen.getByTestId(D);
    expect(await within(drawer).findByTestId(`${D}-delete`)).toBeInTheDocument();
    await user.type(name, ' Surat');
    await user.click(within(drawer).getByTestId(`${D}-save`));

    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(await pressToastAction(notifyMock.error)).toBe('Reload');
    await waitFor(() =>
      expect(within(drawer).getByTestId(`${D}-gst`)).toHaveValue('24AAACN1111A1Z5'),
    );
    expect(name).toHaveValue('NH Pharma');
    // Owed money by now: no Delete.
    expect(within(drawer).queryByTestId(`${D}-delete`)).not.toBeInTheDocument();

    await user.type(name, ' Surat');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updateSupplier).toHaveBeenLastCalledWith({
      record: fresh,
      input: expect.objectContaining({
        name: 'NH Pharma Surat',
        gstNumber: '24AAACN1111A1Z5',
      }),
      idempotencyKey: expect.any(String),
    });
  });

  it('offers no Reload on a new supplier — there is nothing to read again', async () => {
    const user = setup();
    vi.mocked(createSupplier).mockRejectedValue(staleRefusal());
    renderMedicalDrawer(
      <SupplierDrawer mode="create" prefill={{ name: 'Om' }} open onClose={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    await expect(pressToastAction(notifyMock.error)).rejects.toThrow('no toast');
  });

  it('offers Delete, and no Pay, on a supplier owed nothing', async () => {
    renderMedicalDrawer(
      <SupplierDrawer
        mode="edit"
        supplier={PAID_UP}
        open
        onClose={vi.fn()}
        onPay={vi.fn()}
      />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-delete`)).toBeInTheDocument();
    expect(within(drawer).queryByTestId(`${D}-quick-fill-pay`)).not.toBeInTheDocument();
  });

  it('stacked: "Back" · "Add supplier", the new supplier handed back', async () => {
    const user = setup();
    const onSaved = vi.fn();
    vi.mocked(createSupplier).mockResolvedValue(supplierRow({ name: 'Om Pharma' }));
    renderMedicalDrawer(
      <SupplierDrawer
        mode="create"
        prefill={{ name: 'Om Pharma' }}
        open
        onClose={vi.fn()}
        stacked
        onSaved={onSaved}
        testId={`${D}-stacked`}
      />,
    );
    const drawer = await screen.findByTestId(`${D}-stacked`);
    expect(within(drawer).getByTestId(`${D}-stacked-save`)).toHaveTextContent(
      'Add supplier',
    );
    await user.click(within(drawer).getByTestId(`${D}-stacked-save`));
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Om Pharma' }),
      ),
    );
  });

  it('shows the shell while a deep-linked supplier loads', async () => {
    renderMedicalDrawer(
      <SupplierDrawer mode="edit" supplier={undefined} open onClose={vi.fn()} />,
    );
    expect(await screen.findByTestId(`${D}-skeleton`)).toBeInTheDocument();
  });
});
