import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../shared/medical-records-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSupplierCredit: vi.fn(),
}));
vi.mock('../../../shared/medical-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllSuppliers: vi.fn(),
}));
vi.mock('@/shared/api/app/medicines-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchMedicine: vi.fn(),
}));
import { fetchMedicine, medicineQueryKeys } from '@/shared/api/app/medicines-api.ts';
import type { MedicineRow } from '@/shared/api/app/medicines-contracts.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi, withoutBidiMarks } from '@/tests/utils/bidi-marks.ts';
import { expectAsksAndKeeps } from '@/tests/utils/discard-prompt.ts';
import {
  medicineRow,
  supplierCreditRow,
  supplierRow,
} from '@/tests/utils/medical-doubles.ts';

import {
  renderMedicalDrawer,
  resetMedicalRoutes,
} from '../../../__tests__/integration/medical-test-router.tsx';
import {
  pressToastAction,
  staleRefusal,
} from '../../../__tests__/integration/stale-save-doubles.ts';
import { fetchAllSuppliers } from '../../../shared/medical-api.ts';
import { createSupplierCredit } from '../../../shared/medical-records-api.ts';
import { returnQuote } from './expiring-return.ts';
import { ExpiringReturnDrawer } from './ExpiringReturnDrawer.tsx';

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

const D = 'expiring-return-drawer';
const AKSHAR_ID = 'sup_akshar000000000000000';
const KR_ID = 'sup_krmedical000000000000';
const ANKUR_ID = 'sup_ankur0000000000000000';
const GLYCOLAC_BATCH_ID = 'mbt_glyco0260000000000000';

/** Glycolac Cream: 3 left in 026-312 at ₹123, bought from Akshar Medicines. */
const GLYCOLAC = medicineRow({
  id: 'med_glyco0000000000000000',
  seq: 456,
  name: 'Glycolac Cream',
  stock: 3,
  nearest: { batchNo: '026-312', expiry: '11/26', daysLeft: 48 },
  batches: [
    {
      id: GLYCOLAC_BATCH_ID,
      batchNo: '026-312',
      expiry: '11/26',
      qty: 3,
      purchaseRate: 123,
      supplierId: AKSHAR_ID,
      expired: false,
    },
  ],
  supplierRates: [
    {
      supplierId: AKSHAR_ID,
      supplierName: 'Akshar Medicines',
      rate: 123,
      free: 0,
      leadDays: 2,
    },
  ],
});

/** Uncap: 8 in CSH26044 at ₹440; K R Medical Agency ₹440 · Akshar ₹452. */
const UNCAP = medicineRow({
  id: 'med_uncap0000000000000000',
  seq: 458,
  name: 'Uncap',
  stock: 8,
  nearest: { batchNo: 'CSH26044', expiry: '12/26', daysLeft: 79 },
  batches: [
    {
      id: 'mbt_uncap0000000000000000',
      batchNo: 'CSH26044',
      expiry: '12/26',
      qty: 8,
      purchaseRate: 440,
      supplierId: KR_ID,
      expired: false,
    },
  ],
  supplierRates: [
    {
      supplierId: AKSHAR_ID,
      supplierName: 'Akshar Medicines',
      rate: 452,
      free: 0,
      leadDays: 2,
    },
    {
      supplierId: KR_ID,
      supplierName: 'K R Medical Agency',
      rate: 440,
      free: 0,
      leadDays: 1,
    },
  ],
});

const setup = () =>
  userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });

beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  signInTestMember();
  vi.mocked(fetchAllSuppliers).mockResolvedValue([
    supplierRow({ id: AKSHAR_ID, name: 'Akshar Medicines' }),
    supplierRow({ id: KR_ID, name: 'K R Medical Agency' }),
    supplierRow({ id: ANKUR_ID, name: 'Ankur Pharma' }),
  ]);
  vi.mocked(createSupplierCredit).mockResolvedValue(
    supplierCreditRow({
      supplierId: AKSHAR_ID,
      supplierName: 'Akshar Medicines',
      batchId: GLYCOLAC_BATCH_ID,
      qty: 3,
      rate: 123,
      amount: 369,
    }),
  );
});
afterEach(() => resetMedicalRoutes());

describe('ExpiringReturnDrawer (medical.md:297–309)', () => {
  it('returns the whole batch to its supplier as a supplier credit, previewing qty × rate', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ExpiringReturnDrawer medicine={GLYCOLAC} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-supplier`)).toHaveTextContent(
      'Akshar Medicines',
    );
    expect(within(drawer).getByTestId(`${D}-title`)).toHaveTextContent(
      'Return expiring stock',
    );
    // The sub's medicine, batch and expiry are isolated tokens.
    expect(drawer).toHaveTextContent(
      `${fsi('Glycolac Cream')} · batch ${fsi('026-312')}`,
    );
    expect(withoutBidiMarks(drawer.textContent)).toMatch(
      /Glycolac Cream · batch 026-312 · expires 11\/26/,
    );
    expect(within(drawer).getByTestId(`${D}-badges`)).toHaveTextContent('Credit ₹369');
    expect(within(drawer).getByTestId(`${D}-badges`)).toHaveTextContent('48 days left');
    expect(within(drawer).getByTestId(`${D}-credit`)).toHaveTextContent('₹369');
    expect(within(drawer).getByTestId(`${D}-summary`)).toHaveTextContent(
      'Credit reduces what you owe Akshar Medicines',
    );
    expect(await axeForDialog(drawer)).toHaveNoViolations();

    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // The supplier, the batch and the packs (MD34); the server sets the credit off.
    expect(createSupplierCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        input: {
          supplierId: AKSHAR_ID,
          batchId: GLYCOLAC_BATCH_ID,
          qty: 3,
          expectedAmount: 369,
        },
        idempotencyKey: expect.any(String),
      }),
    );
    expect(notifyMock.success).toHaveBeenCalledWith(
      '3 returned · ₹369 credit from Akshar Medicines',
    );
  });

  it('starts on the cheapest supplier and caps the quantity at the batch', async () => {
    const user = setup();
    renderMedicalDrawer(<ExpiringReturnDrawer medicine={UNCAP} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-supplier`)).toHaveTextContent(
      'K R Medical Agency',
    );
    expect(drawer).toHaveTextContent('of 8');
    const qty = within(drawer).getByTestId(`${D}-qty`);
    await user.clear(qty);
    await user.type(qty, '2');
    expect(within(drawer).getByTestId(`${D}-credit`)).toHaveTextContent('₹880');
    await user.click(within(drawer).getByTestId(`${D}-qty-increase`));
    expect(within(drawer).getByTestId(`${D}-credit`)).toHaveTextContent('₹1,320');
  });

  it('sends back a whole batch of 10,000 tablets (bug 58)', async () => {
    const user = setup();
    const onClose = vi.fn();
    const vitamin = medicineRow({
      ...UNCAP,
      unitsPerPack: 100,
      stock: 10_000,
      batches: [{ ...UNCAP.batches[0]!, qty: 10_000 }],
    });
    renderMedicalDrawer(<ExpiringReturnDrawer medicine={vitamin} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByTestId(`${D}-qty`)).toHaveValue('10000');
    await user.click(within(drawer).getByTestId(`${D}-save`));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(vi.mocked(createSupplierCredit).mock.calls[0]?.[0].input.qty).toBe(10_000);
  });

  it('asks before a changed quantity is lost; as it opened, it closes at once (bug 61)', async () => {
    const user = setup();
    const onClose = vi.fn();
    renderMedicalDrawer(<ExpiringReturnDrawer medicine={UNCAP} onClose={onClose} />);
    const drawer = await screen.findByTestId(D);
    const qty = within(drawer).getByTestId(`${D}-qty`);
    const cancel = () => user.click(within(drawer).getByTestId(`${D}-dismiss`));
    await user.clear(qty);
    await user.type(qty, '2');
    await expectAsksAndKeeps(user, cancel);
    expect(qty).toHaveValue('2');
    expect(onClose).not.toHaveBeenCalled();
    await user.clear(qty);
    await user.type(qty, '8');
    await cancel();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('prices a loose-selling medicine by its share of the pack, as the server does (MS18)', async () => {
    const user = setup();
    // A strip of 10 at ₹125.55: 60 units in stock, six of them ₹75.33.
    const strip = medicineRow({
      ...UNCAP,
      unitsPerPack: 10,
      stock: 60,
      batches: [{ ...UNCAP.batches[0]!, qty: 60, purchaseRate: 125.55 }],
    });
    renderMedicalDrawer(<ExpiringReturnDrawer medicine={strip} onClose={vi.fn()} />);
    const drawer = await screen.findByTestId(D);
    expect(drawer).toHaveTextContent('of 60');
    const qty = within(drawer).getByTestId(`${D}-qty`);
    await user.clear(qty);
    await user.type(qty, '6');
    expect(within(drawer).getByTestId(`${D}-credit`)).toHaveTextContent('₹75.33');
  });

  it('is closed without a medicine, and read-only for a viewer', async () => {
    const view = renderMedicalDrawer(
      <ExpiringReturnDrawer medicine={null} onClose={vi.fn()} />,
    );
    expect(screen.queryByTestId(D)).not.toBeInTheDocument();
    view.unmount();
    renderMedicalDrawer(<ExpiringReturnDrawer medicine={GLYCOLAC} onClose={vi.fn()} />, {
      role: 'accountant',
    });
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).queryByTestId(`${D}-save`)).not.toBeInTheDocument();
  });
});

/** Five packs in one batch, with the batch's rate and the suppliers' prices a test is about. */
function fivePacks(options: {
  batchRate: number | null;
  prices?: { supplierId: string; supplierName: string; rate: number }[];
  qty?: number;
  batchSupplierId?: string | null;
  unitsPerPack?: number;
}): MedicineRow {
  const qty = options.qty ?? 5;
  return medicineRow({
    ...GLYCOLAC,
    stock: qty,
    unitsPerPack: options.unitsPerPack ?? 1,
    batches: [
      {
        ...GLYCOLAC.batches[0]!,
        qty,
        purchaseRate: options.batchRate,
        supplierId: options.batchSupplierId ?? null,
      },
    ],
    supplierRates: (options.prices ?? []).map((price) => ({
      ...price,
      free: 0,
      leadDays: 2,
    })),
  });
}

const AKSHAR_AT = (rate: number) => ({
  supplierId: AKSHAR_ID,
  supplierName: 'Akshar Medicines',
  rate,
});

const refusal = (status: number, error: Record<string, unknown>) =>
  new HttpError(`HTTP ${status}`, status, '/api/v1/app/suppliers/sup_x/credits', 'POST', {
    error,
  });

/** The drawer open on `medicine`. */
async function openDrawer(medicine: MedicineRow, onClose = vi.fn()) {
  const user = setup();
  const view = renderMedicalDrawer(
    <ExpiringReturnDrawer medicine={medicine} onClose={onClose} />,
  );
  const drawer = await screen.findByTestId(D);
  const part = (name: string) => within(drawer).getByTestId(`${D}-${name}`);
  const pick = async (supplierId: string) => {
    await user.click(part('supplier'));
    await user.click(await screen.findByTestId(`${D}-supplier-option-${supplierId}`));
  };
  const save = () => user.click(part('save'));
  return { ...view, user, onClose, drawer, part, pick, save };
}

/** What the last save sent. */
const sentInput = () => vi.mocked(createSupplierCredit).mock.lastCall?.[0].input;

describe('the credit is priced as the server prices it (fix-medicine-stock-returns)', () => {
  it.each([
    [
      'the batch’s own rate first',
      fivePacks({ batchRate: 200, prices: [AKSHAR_AT(150)] }),
    ],
    [
      'the supplier’s price without one',
      fivePacks({ batchRate: null, prices: [AKSHAR_AT(200)] }),
    ],
    [
      'the supplier’s price when the batch holds 0',
      fivePacks({ batchRate: 0, prices: [AKSHAR_AT(200)] }),
    ],
  ])('%s: 5 packs are ₹1,000, on screen and sent', async (_case, medicine) => {
    const { part, save, onClose } = await openDrawer(medicine);
    expect(part('credit')).toHaveTextContent('₹1,000');
    await save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sentInput()).toEqual({
      supplierId: AKSHAR_ID,
      batchId: GLYCOLAC_BATCH_ID,
      qty: 5,
      expectedAmount: 1000,
    });
  });

  it('a loose medicine sends the units’ share of the pack’s rate, rounded once', async () => {
    const { part, save } = await openDrawer(
      fivePacks({ batchRate: 0, prices: [AKSHAR_AT(125.55)], qty: 6, unitsPerPack: 10 }),
    );
    expect(part('credit')).toHaveTextContent('₹75.33');
    expect(part('qty')).toHaveAccessibleName('Quantity (units)');
    await save();
    await waitFor(() =>
      expect(sentInput()).toEqual(
        expect.objectContaining({ qty: 6, expectedAmount: 75.33 }),
      ),
    );
  });

  it('a price that leaves the return at ₹0 is no price: the pack’s price is asked', async () => {
    const { user, part } = await openDrawer(
      fivePacks({
        batchRate: 0.04,
        prices: [AKSHAR_AT(0.04)],
        qty: 1,
        unitsPerPack: 10,
      }),
    );
    await user.type(part('pack-price'), '5');
    expect(part('credit')).toHaveTextContent('₹0.50');
  });

  // clinozy-be's own table (MS18): another figure is a 409 on every save.
  it.each([
    [118, 15, 150, 118_000],
    [10.25, 10, 25, 2_563],
    [12.35, 10, 25, 3_088],
    [0.57, 2, 1, 29],
    [100, 3, 3, 10_000],
  ])(
    'a pack at ₹%d of %d units: %d units are %d paise',
    (batchRate, unitsPerPack, qty, paise) => {
      const medicine = fivePacks({ batchRate, unitsPerPack });
      const quote = returnQuote({ medicine, batch: medicine.batches[0]! }, null, {
        qty,
        packPrice: '',
      });
      expect(quote).toEqual({ asksPrice: false, typedPaise: 0, creditPaise: paise });
    },
  );

  it('the toast names what the server saved', async () => {
    vi.mocked(createSupplierCredit).mockResolvedValue(
      supplierCreditRow({ supplierName: 'Akshar Medicines', qty: 5, amount: 1000 }),
    );
    const { save } = await openDrawer(
      fivePacks({ batchRate: 200, prices: [AKSHAR_AT(1)] }),
    );
    await save();
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        '5 returned · ₹1,000 credit from Akshar Medicines',
      ),
    );
  });
});

describe('stock with no price on file', () => {
  it('asks before a typed price is lost', async () => {
    const { user, part, onClose } = await openDrawer(fivePacks({ batchRate: 0 }));
    await user.type(part('pack-price'), '200');
    await expectAsksAndKeeps(user, () => user.click(part('dismiss')));
    expect(part('pack-price')).toHaveValue('200');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks for a pack’s price, refuses without one, and credits what is typed', async () => {
    const { user, drawer, part, save, onClose } = await openDrawer(
      fivePacks({ batchRate: 0, prices: [AKSHAR_AT(0)], batchSupplierId: ANKUR_ID }),
    );
    // The supplier the batch came from, as none has a price.
    await waitFor(() => expect(part('supplier')).toHaveTextContent('Ankur Pharma'));
    expect(drawer).toHaveTextContent('Price of one pack, with GST');
    expect(part('credit')).toHaveTextContent('₹0');

    await save();
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Enter the price of one pack',
    );
    expect(part('pack-price')).toHaveFocus();
    expect(createSupplierCredit).not.toHaveBeenCalled();
    expect(await axeForDialog(drawer)).toHaveNoViolations();

    await user.type(part('pack-price'), '200.50');
    expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument();
    expect(part('credit')).toHaveTextContent('₹1,002.50');
    await save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sentInput()).toEqual({
      supplierId: ANKUR_ID,
      batchId: GLYCOLAC_BATCH_ID,
      qty: 5,
      packRate: 200.5,
      expectedAmount: 1002.5,
    });
  });

  it('says to pick a supplier when none is known', async () => {
    const { drawer, pick, part, save } = await openDrawer(fivePacks({ batchRate: 200 }));
    await save();
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Pick a supplier');
    expect(notifyMock.warning).toHaveBeenCalledWith('Pick a supplier');
    expect(createSupplierCredit).not.toHaveBeenCalled();
    await pick(KR_ID);
    expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument();
    expect(part('supplier')).toHaveTextContent('K R Medical Agency');
    await save();
    await waitFor(() => expect(sentInput()?.supplierId).toBe(KR_ID));
  });

  it('lists priced suppliers first, then the others; the price goes with a supplier who has one', async () => {
    const { user, drawer, part, pick, save } = await openDrawer(
      fivePacks({
        batchRate: null,
        prices: [
          AKSHAR_AT(220),
          { supplierId: KR_ID, supplierName: 'K R Medical Agency', rate: 200 },
        ],
      }),
    );
    expect(part('supplier')).toHaveTextContent('K R Medical Agency');
    await user.click(part('supplier'));
    await screen.findByTestId(`${D}-supplier-option-${ANKUR_ID}`);
    const options = screen.getAllByTestId(new RegExp(`^${D}-supplier-option-`));
    expect(options.map((option) => option.dataset.testid)).toEqual(
      [KR_ID, AKSHAR_ID, ANKUR_ID].map((id) => `${D}-supplier-option-${id}`),
    );
    expect(options[1]).toHaveTextContent('Bought at ₹220');
    expect(options[2]).not.toHaveTextContent('Bought at');
    await user.click(options[2]!);

    await user.type(part('pack-price'), '90');
    expect(part('credit')).toHaveTextContent('₹450');
    await pick(AKSHAR_ID);
    expect(within(drawer).queryByTestId(`${D}-pack-price`)).not.toBeInTheDocument();
    expect(part('credit')).toHaveTextContent('₹1,100');
    await save();
    await waitFor(() => expect(createSupplierCredit).toHaveBeenCalled());
    expect(sentInput()).toEqual({
      supplierId: AKSHAR_ID,
      batchId: GLYCOLAC_BATCH_ID,
      qty: 5,
      expectedAmount: 1100,
    });
  });
});

describe('the clinic’s supplier list', () => {
  it('says why it failed, and Retry brings the suppliers', async () => {
    vi.mocked(fetchAllSuppliers).mockRejectedValueOnce(
      new HttpError('HTTP 500', 500, '/app/suppliers', 'GET'),
    );
    const { user, drawer, pick, part } = await openDrawer(fivePacks({ batchRate: 200 }));
    const failure = await within(drawer).findByTestId('retry-error');
    expect(failure).toHaveTextContent('An internal server error occurred');
    expect(await axeForDialog(drawer)).toHaveNoViolations();
    await user.click(within(failure).getByTestId('retry-button'));
    await waitFor(() => expect(failure).not.toBeInTheDocument());
    await pick(KR_ID);
    expect(part('supplier')).toHaveTextContent('K R Medical Agency');
  });

  it('a priced supplier still takes the return when the list failed', async () => {
    vi.mocked(fetchAllSuppliers).mockRejectedValue(
      new HttpError('HTTP 500', 500, '/app/suppliers', 'GET'),
    );
    const { drawer, save, onClose } = await openDrawer(GLYCOLAC);
    await within(drawer).findByTestId('retry-error');
    await save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sentInput()?.supplierId).toBe(AKSHAR_ID);
  });

  it('shows the picker’s loading rows until it comes, then the suppliers', async () => {
    const list = Promise.withResolvers<ReturnType<typeof supplierRow>[]>();
    vi.mocked(fetchAllSuppliers).mockReturnValue(list.promise);
    const { user, part } = await openDrawer(fivePacks({ batchRate: 200 }));
    await user.click(part('supplier'));
    expect(await screen.findByTestId(`${D}-supplier-loading`)).toBeInTheDocument();
    list.resolve([supplierRow({ id: KR_ID, name: 'K R Medical Agency' })]);
    expect(
      await screen.findByTestId(`${D}-supplier-option-${KR_ID}`),
    ).toBeInTheDocument();
    expect(screen.queryByTestId(`${D}-supplier-loading`)).not.toBeInTheDocument();
    expect(fetchAllSuppliers).toHaveBeenCalledTimes(1);
  });

  it('keeps the priced suppliers pickable while the rest load', async () => {
    vi.mocked(fetchAllSuppliers).mockReturnValue(Promise.withResolvers<never>().promise);
    const { user, part } = await openDrawer(UNCAP);
    await user.click(part('supplier'));
    expect(await screen.findByTestId(`${D}-supplier-more-loading`)).toBeInTheDocument();
    await user.click(screen.getByTestId(`${D}-supplier-option-${AKSHAR_ID}`));
    expect(part('supplier')).toHaveTextContent('Akshar Medicines');
  });

  it('a clinic with no supplier reads so', async () => {
    vi.mocked(fetchAllSuppliers).mockResolvedValue([]);
    const { user, part } = await openDrawer(fivePacks({ batchRate: 200 }));
    await user.click(part('supplier'));
    await waitFor(() =>
      expect(screen.getByTestId(`${D}-supplier-empty`)).toHaveTextContent(
        'No supplier matches',
      ),
    );
  });
});

describe('a save that is refused', () => {
  it('a double click sends one return', async () => {
    const late = Promise.withResolvers<ReturnType<typeof supplierCreditRow>>();
    vi.mocked(createSupplierCredit).mockReturnValue(late.promise);
    const { user, part, onClose } = await openDrawer(GLYCOLAC);
    await user.dblClick(part('save'));
    expect(createSupplierCredit).toHaveBeenCalledTimes(1);
    late.resolve(supplierCreditRow());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('Retry after a lost answer sends the same return with the same key', async () => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(
      new HttpError('Network', 0, '/credits', 'POST'),
    );
    const { save, onClose } = await openDrawer(GLYCOLAC);
    await save();
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(fetchMedicine).not.toHaveBeenCalled();
    expect(await pressToastAction(notifyMock.error)).toBe('Retry');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [first, second] = vi.mocked(createSupplierCredit).mock.calls;
    expect(second).toEqual(first);
  });

  it('a changed price offers Reload: the new credit and stock show, the picks stay', async () => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(staleRefusal());
    const both = (akshar: number, kr: number, qty: number) =>
      fivePacks({
        batchRate: null,
        qty,
        prices: [
          AKSHAR_AT(akshar),
          { supplierId: KR_ID, supplierName: 'K R Medical Agency', rate: kr },
        ],
      });
    // The other supplier is the cheapest by now, and one pack is gone.
    vi.mocked(fetchMedicine).mockResolvedValue(both(250, 100, 4));
    const { drawer, part, save, onClose } = await openDrawer(both(200, 300, 5));
    await save();
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(part('credit')).toHaveTextContent('₹1,000');
    expect(fetchMedicine).not.toHaveBeenCalled();
    expect(await pressToastAction(notifyMock.error)).toBe('Reload');
    await waitFor(() => expect(part('credit')).toHaveTextContent('₹1,000'));
    await waitFor(() => expect(drawer).toHaveTextContent('of 4'));
    expect(part('qty')).toHaveValue('4');
    expect(part('supplier')).toHaveTextContent('Akshar Medicines');
    expect(onClose).not.toHaveBeenCalled();
    await save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sentInput()).toMatchObject({
      supplierId: AKSHAR_ID,
      qty: 4,
      expectedAmount: 1000,
    });
  });

  it('nothing typed: after Reload it still closes at once', async () => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(staleRefusal());
    const both = (akshar: number, qty: number) =>
      fivePacks({
        batchRate: null,
        qty,
        prices: [
          AKSHAR_AT(akshar),
          { supplierId: KR_ID, supplierName: 'K R Medical Agency', rate: 220 },
        ],
      });
    // Another supplier is the cheapest by now, and the batch has grown.
    vi.mocked(fetchMedicine).mockResolvedValue(both(250, 8));
    const { user, drawer, part, save, onClose } = await openDrawer(both(200, 5));
    await save();
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    await pressToastAction(notifyMock.error);
    await waitFor(() => expect(drawer).toHaveTextContent('of 8'));
    expect(part('qty')).toHaveValue('5');
    await user.click(part('dismiss'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('Reload keeps a typed price', async () => {
    const bare = fivePacks({ batchRate: null, batchSupplierId: ANKUR_ID });
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(staleRefusal());
    vi.mocked(fetchMedicine).mockResolvedValue(
      fivePacks({ batchRate: null, batchSupplierId: ANKUR_ID, qty: 2 }),
    );
    const { user, drawer, part, save } = await openDrawer(bare);
    await waitFor(() => expect(part('supplier')).toHaveTextContent('Ankur Pharma'));
    await user.type(part('pack-price'), '50');
    await save();
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    await pressToastAction(notifyMock.error);
    await waitFor(() => expect(drawer).toHaveTextContent('of 2'));
    expect(part('pack-price')).toHaveValue('50');
    expect(part('credit')).toHaveTextContent('₹100');
  });

  it.each([
    [
      'an emptied batch',
      () => Promise.resolve(fivePacks({ batchRate: 200, qty: 0 })),
      'Only 0 of Glycolac Cream · 026-312 in stock',
    ],
    [
      'a deleted medicine',
      () => Promise.reject(new HttpError('Gone', 404, '/app/medicines/med_x', 'GET')),
      'Medicine not found · it may have been deleted',
    ],
  ])('Reload on %s closes and says so', async (_case, read, message) => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(staleRefusal());
    vi.mocked(fetchMedicine).mockImplementation(read);
    const { save, onClose } = await openDrawer(GLYCOLAC);
    await save();
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    await pressToastAction(notifyMock.error);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(notifyMock.info).toHaveBeenCalledWith(message);
  });

  it('a Reload that fails says so and keeps the form', async () => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(staleRefusal());
    vi.mocked(fetchMedicine).mockRejectedValue(
      new HttpError('Offline', 0, '/app/medicines/med_x', 'GET'),
    );
    const { part, save, onClose } = await openDrawer(GLYCOLAC);
    await save();
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
    await pressToastAction(notifyMock.error);
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(2));
    expect(onClose).not.toHaveBeenCalled();
    expect(part('credit')).toHaveTextContent('₹369');
  });

  it('an answer that comes after the drawer closed changes nothing', async () => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(staleRefusal());
    const late = Promise.withResolvers<MedicineRow>();
    vi.mocked(fetchMedicine).mockReturnValue(late.promise);
    const { save, onClose, unmount } = await openDrawer(GLYCOLAC);
    await save();
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    await pressToastAction(notifyMock.error);
    await waitFor(() => expect(fetchMedicine).toHaveBeenCalled());
    unmount();
    late.resolve(fivePacks({ batchRate: 200, qty: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onClose).not.toHaveBeenCalled();
    expect(notifyMock.info).not.toHaveBeenCalled();
  });

  it('too little stock refreshes the lists and shows what is left', async () => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(
      refusal(409, {
        reason: 'not_enough_stock',
        detail: 'Only 1 of Glycolac Cream in stock',
      }),
    );
    vi.mocked(fetchMedicine).mockResolvedValue(fivePacks({ batchRate: 123, qty: 1 }));
    const { drawer, part, save, queryClient, onClose } = await openDrawer(GLYCOLAC);
    const refreshed = vi.spyOn(queryClient, 'invalidateQueries');
    await save();
    await waitFor(() => expect(drawer).toHaveTextContent('of 1'));
    expect(notifyMock.error).toHaveBeenCalledWith('Only 1 of Glycolac Cream in stock');
    expect(part('credit')).toHaveTextContent('₹123');
    expect(refreshed).toHaveBeenCalledWith({ queryKey: medicineQueryKeys.all });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a price removed meanwhile (400 pack_rate) brings up the price field', async () => {
    vi.mocked(createSupplierCredit).mockRejectedValueOnce(
      refusal(400, {
        type: 'validation_error',
        errors: [{ field: 'pack_rate', message: 'Enter the price of one pack' }],
      }),
    );
    vi.mocked(fetchMedicine).mockResolvedValue(fivePacks({ batchRate: null }));
    const { drawer, part, save } = await openDrawer(
      fivePacks({ batchRate: null, prices: [AKSHAR_AT(200)] }),
    );
    await save();
    await waitFor(() => expect(part('pack-price')).toBeInTheDocument());
    expect(within(drawer).getByRole('alert')).toHaveTextContent(
      'Enter the price of one pack',
    );
    expect(part('supplier')).toHaveTextContent('Akshar Medicines');
  });
});
