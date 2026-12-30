import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OrganizationPermission } from '@/core/types/permissions.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { fetchRecentContacts, searchContacts } from '@/shared/api/app/contacts-api.ts';
import {
  fetchInvoiceTotals,
  invoiceQueryKeys,
  listOpenInvoices,
} from '@/shared/api/app/invoices-api.ts';
import { fetchOwnBranchesOnly } from '@/shared/api/app/own-branches-api.ts';
import { fetchPatient } from '@/shared/api/app/patients-api.ts';
import {
  fetchPayment,
  receivePayment,
  updatePayment,
} from '@/shared/api/app/payments-api.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { patientRecord } from '@/tests/utils/patient-doubles.ts';
import {
  invoiceRecord,
  ledgerRow,
  TEST_INVOICE_ID,
  TEST_MONEY_CONTACT_ID,
  TEST_MONEY_PATIENT_ID,
} from '@/tests/utils/payments-doubles.ts';
import { renderTurning } from '@/tests/utils/render-turning.tsx';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { ReceivePaymentDrawer } from './ReceivePaymentDrawer.tsx';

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
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));
// Payment received plays its animation through lottie-web, which jsdom cannot draw.
vi.mock('lottie-web/build/player/lottie_light', () => ({
  default: {
    loadAnimation: () => ({ totalFrames: 1, goToAndStop: vi.fn(), destroy: vi.fn() }),
  },
}));
vi.mock('@/shared/api/app/feedback-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPatientFeedback: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/shared/api/app/payments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  receivePayment: vi.fn(),
  updatePayment: vi.fn(),
  fetchPayment: vi.fn(),
}));
vi.mock('@/shared/api/app/invoices-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listOpenInvoices: vi.fn(),
  fetchInvoiceTotals: vi.fn(),
}));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatient: vi.fn(),
}));
vi.mock('@/shared/api/app/contacts-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  searchContacts: vi.fn(),
  fetchRecentContacts: vi.fn(),
}));

vi.mock('@/shared/api/app/own-branches-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchOwnBranchesOnly: vi.fn(async () => false),
}));

const D = 'receive-drawer';

/** Every code the Front desk holds in the ledger. */
const DESK: readonly OrganizationPermission[] = [
  'organization:read',
  'payment:read',
  'payment:create',
  'payment:update',
  'contact:read',
];

/** Kavya Mehta, patient #2. */
const KAVYA = patientRecord({
  id: TEST_MONEY_PATIENT_ID,
  contactId: TEST_MONEY_CONTACT_ID,
  seq: 2,
  firstName: 'Kavya',
  lastName: 'Mehta',
  name: 'Kavya Mehta',
});

/** Rohan Iyer, patient #3. */
const ROHAN = patientRecord({
  id: 'pat_rohan00000000000000003',
  contactId: 'con_rohan00000000000000003',
  seq: 3,
  firstName: 'Rohan',
  lastName: 'Iyer',
  name: 'Rohan Iyer',
});

/** Her open invoices, oldest first: #4 (₹1,250.50 due) and #5 (₹100 due). */
const OPEN = [
  invoiceRecord({ id: 'invc_older0000000000000001', seq: 4, due: 1250.5 }),
  invoiceRecord(),
];

/** A patient as the contact search answers them. */
const hitOf = (patient: typeof KAVYA) => ({
  id: patient.contactId,
  contactNumber: patient.seq + 2,
  firstName: patient.firstName,
  lastName: patient.lastName,
  name: patient.name,
  primaryPhone: patient.phone,
  email: null,
  instagramHandles: [],
  defaultChannel: 'whatsapp' as const,
  preferenceTags: [],
  patientId: patient.id,
  patientNumber: patient.seq,
  openLeadId: null,
  lastActivityAt: null,
  lastReceivedAt: null,
  isAwaitingReply: false,
  updatedAt: '2026-10-09T20:01:53.622Z',
});

const part = (id: string) => screen.getByTestId(`${D}-${id}`);
const words = (key: string, options: Record<string, unknown> = {}) =>
  i18n.t(key, { ns: 'payments', ...options });

/** A refusal as clinozy-be answers it. */
const conflict = (reason: string, detail = 'Refused') =>
  new HttpError(detail, 409, '/app/payments', 'POST', {
    error: { type: 'request_error', code: 'conflict', reason, detail },
  });

function setUser() {
  return userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
}

/** Sign in a member holding `codes`. */
function signIn(codes: readonly OrganizationPermission[] = DESK) {
  signInTestMember();
  useOrganizationStore.getState().setPermissions([...codes]);
}

beforeEach(() => {
  viewport.tier = 'desktop';
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  vi.mocked(listOpenInvoices).mockReset().mockResolvedValue(OPEN);
  vi.mocked(fetchInvoiceTotals).mockReset().mockResolvedValue({ due: 1350.5, paid: 400 });
  vi.mocked(fetchPatient)
    .mockReset()
    .mockImplementation(async (id) => (id === ROHAN.id ? ROHAN : KAVYA));
  vi.mocked(fetchRecentContacts).mockReset().mockResolvedValue([]);
  // Both as the patient field's search finds them (`GET /app/contacts?is_patient=true`).
  vi.mocked(searchContacts)
    .mockReset()
    .mockResolvedValue([hitOf(KAVYA), hitOf(ROHAN)]);
  vi.mocked(receivePayment).mockReset();
  vi.mocked(updatePayment).mockReset();
  vi.mocked(fetchPayment).mockReset();
  signIn();
});
afterEach(() => useOrganizationStore.getState().clearOrganization());

/** Pick a patient in "Who is paying". */
async function pick(user: ReturnType<typeof setUser>, patient: typeof KAVYA) {
  await user.click(await screen.findByTestId(`${D}-patient`));
  await user.type(await screen.findByTestId(`${D}-patient-search`), patient.firstName);
  await user.click(await screen.findByTestId(`${D}-patient-option-${patient.id}`));
}

/** Open a new receipt prefilled with Kavya (`?patient=`), and wait for her invoice. */
async function openForKavya(onClose = vi.fn(), invoice?: string) {
  renderWithProviders(
    <ReceivePaymentDrawer
      open
      mode="create"
      prefill={{ patient: TEST_MONEY_PATIENT_ID, invoice }}
      onClose={onClose}
    />,
  );
  await screen.findByTestId(`${D}-invoice-${invoice ?? 'invc_older0000000000000001'}`);
  return onClose;
}

describe('ReceivePaymentDrawer — new (payments.md:95–110)', () => {
  it('opens on "Who is paying" with the invoice field waiting for a patient', async () => {
    const { baseElement } = renderWithProviders(
      <ReceivePaymentDrawer open mode="create" prefill={{}} onClose={vi.fn()} />,
    );
    const drawer = await screen.findByTestId(D);
    expect(within(drawer).getByText('Receive payment')).toBeInTheDocument();
    expect(within(drawer).getByText('Who is paying')).toBeInTheDocument();
    expect(part('invoice')).toHaveTextContent('Pick the patient first');
    expect(part('summary')).toHaveTextContent('UPI · ₹0');
    expect(part('save')).toHaveTextContent('Record ₹0');
    expect(screen.queryByTestId(`${D}-quick-fill`)).toBeNull();
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
  });

  it('requires a patient: "Pick a patient", and nothing is sent', async () => {
    const user = setUser();
    renderWithProviders(
      <ReceivePaymentDrawer open mode="create" prefill={{}} onClose={vi.fn()} />,
    );
    await user.click(await screen.findByTestId(`${D}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Pick a patient');
    expect(receivePayment).not.toHaveBeenCalled();
  });

  it('arrives filled from ?patient=: their oldest open invoice, its due in UPI, Quick fill', async () => {
    await openForKavya();
    const chip = part('invoice-invc_older0000000000000001');
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(chip).toHaveTextContent('#4 · ₹1,250.50');
    expect(part(`invoice-${TEST_INVOICE_ID}`)).toHaveTextContent('#5 · ₹100');
    expect(part('splits-total')).toHaveTextContent('Total ₹1,250.50 · due ₹1,250.50');
    expect(part('save')).toHaveTextContent('Record ₹1,250.50');
    expect(part('quick-fill-full')).toHaveTextContent('Full · ₹1,250.50');
    expect(part('quick-fill-half')).toHaveTextContent('Half · ₹625');
    expect(part('tag')).toHaveTextContent('#2');
    expect(listOpenInvoices).toHaveBeenCalledWith(TEST_MONEY_PATIENT_ID);
  });

  it('refuses more than the invoice’s due, and records the due against it — her contact, in rupees', async () => {
    const user = setUser();
    vi.mocked(receivePayment).mockResolvedValue(ledgerRow({ amount: 100 }));
    const onClose = await openForKavya(vi.fn(), TEST_INVOICE_ID);
    const amount = part('splits-amount');
    await user.clear(amount);
    await user.type(amount, '800');
    await user.click(part('save'));
    expect(notifyMock.warning).toHaveBeenCalledWith('More than the ₹100 due');
    expect(receivePayment).not.toHaveBeenCalled();

    await user.click(part('quick-fill-full'));
    await user.type(part('reference'), '4321');
    await user.click(part('save'));
    expect(await screen.findByTestId('payment-received-amount')).toHaveTextContent(
      '₹100 received',
    );
    expect(receivePayment).toHaveBeenCalledWith({
      input: expect.objectContaining({
        contactId: TEST_MONEY_CONTACT_ID,
        invoiceId: TEST_INVOICE_ID,
        splits: [{ mode: 'upi', amount: 100 }],
        reference: '4321',
      }),
      idempotencyKey: expect.any(String),
    });
    // The drawer turned into Payment received (feat-payment-celebration D2): no toast, and
    // "Done" closes it the way Save did.
    expect(notifyMock.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(part('done'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('fills the oldest open invoice and its due when a patient is picked; "+ Split" adds a mode', async () => {
    const user = setUser();
    renderWithProviders(
      <ReceivePaymentDrawer open mode="create" prefill={{}} onClose={vi.fn()} />,
    );
    await pick(user, KAVYA);
    const chip = await screen.findByTestId(`${D}-invoice-invc_older0000000000000001`);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(part('splits-total')).toHaveTextContent('Total ₹1,250.50 · due ₹1,250.50');
    await user.click(part('splits-add'));
    expect(screen.getAllByTestId(`${D}-splits-row`)).toHaveLength(2);
  });

  it('keeps an amount typed while the patient’s invoices are still being read', async () => {
    const user = setUser();
    let answer: ((invoices: typeof OPEN) => void) | undefined;
    vi.mocked(listOpenInvoices).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderWithProviders(
      <ReceivePaymentDrawer open mode="create" prefill={{}} onClose={vi.fn()} />,
    );
    await pick(user, KAVYA);
    const amount = part('splits-amount');
    await user.clear(amount);
    await user.type(amount, '500');
    await act(async () => answer?.([]));
    expect(part('splits-amount')).toHaveValue('500');
    expect(part('splits-total')).toHaveTextContent('₹500');
  });

  it('shows the pick at once and holds Record until their invoices are read, then pays the invoice', async () => {
    const user = setUser();
    const read = Promise.withResolvers<typeof OPEN>();
    vi.mocked(listOpenInvoices).mockReturnValue(read.promise);
    vi.mocked(receivePayment).mockResolvedValue(ledgerRow());
    renderWithProviders(
      <ReceivePaymentDrawer open mode="create" prefill={{}} onClose={vi.fn()} />,
    );
    await pick(user, KAVYA);
    await waitFor(() => expect(part('patient')).toHaveTextContent('Kavya Mehta'));
    expect(part('invoice-loading')).toBeInTheDocument();
    expect(part('save')).toBeDisabled();
    // ⌘ / Ctrl Enter presses the same button.
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(receivePayment).not.toHaveBeenCalled();
    expect(notifyMock.warning).not.toHaveBeenCalled();

    await act(async () => read.resolve(OPEN));
    expect(part('save')).toBeEnabled();
    expect(part('save')).toHaveTextContent('Record ₹1,250.50');
    await user.click(part('save'));
    await waitFor(() =>
      expect(receivePayment).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({
            contactId: KAVYA.contactId,
            invoiceId: 'invc_older0000000000000001',
          }),
        }),
      ),
    );
  });

  it('keeps the last patient picked when an earlier one’s invoices arrive late', async () => {
    const user = setUser();
    const kavyas = Promise.withResolvers<typeof OPEN>();
    vi.mocked(listOpenInvoices).mockImplementation((id) =>
      id === KAVYA.id ? kavyas.promise : Promise.resolve([]),
    );
    vi.mocked(receivePayment).mockResolvedValue(ledgerRow({ invoiceId: null }));
    renderWithProviders(
      <ReceivePaymentDrawer open mode="create" prefill={{}} onClose={vi.fn()} />,
    );
    await pick(user, KAVYA);
    await pick(user, ROHAN);
    await waitFor(() => expect(part('save')).toBeEnabled());
    await act(async () => kavyas.resolve(OPEN));
    expect(part('patient')).toHaveTextContent('Rohan Iyer');
    expect(screen.queryByTestId(`${D}-invoice-invc_older0000000000000001`)).toBeNull();
    const amount = part('splits-amount');
    await user.clear(amount);
    await user.type(amount, '500');
    await user.click(part('save'));
    await waitFor(() =>
      expect(receivePayment).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({ contactId: ROHAN.contactId, invoiceId: null }),
        }),
      ),
    );
  });

  it('never leaves the previous patient, or their invoices, up while the next one’s are read', async () => {
    const user = setUser();
    const rohans = Promise.withResolvers<typeof OPEN>();
    await openForKavya();
    vi.mocked(listOpenInvoices).mockReturnValue(rohans.promise);
    await pick(user, ROHAN);
    await waitFor(() => expect(part('patient')).toHaveTextContent('Rohan Iyer'));
    expect(screen.queryByTestId(`${D}-invoice-invc_older0000000000000001`)).toBeNull();
    expect(part('save')).toBeDisabled();
    await act(async () => rohans.resolve([]));
    expect(part('save')).toBeEnabled();
    expect(part('save')).toHaveTextContent('Record ₹0');
  });

  it('records an advance when the invoice is cleared — against no invoice, with no due', async () => {
    const user = setUser();
    vi.mocked(receivePayment).mockResolvedValue(
      ledgerRow({ invoiceId: null, invoice: null }),
    );
    await openForKavya();
    await user.click(part('invoice-invc_older0000000000000001'));
    expect(part('invoice-invc_older0000000000000001')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(part('splits-total')).toHaveTextContent(
      words('receive.totalAdvance', { total: '₹1,250.50' }),
    );
    expect(screen.queryByTestId(`${D}-quick-fill`)).toBeNull();
    await user.click(part('save'));
    await waitFor(() =>
      expect(receivePayment).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({ invoiceId: null, contactId: KAVYA.contactId }),
        }),
      ),
    );
  });

  it('offers Retry in place when the open invoices can’t be read', async () => {
    const user = setUser();
    vi.mocked(listOpenInvoices).mockRejectedValue(new Error('offline'));
    renderWithProviders(
      <ReceivePaymentDrawer
        open
        mode="create"
        prefill={{ patient: TEST_MONEY_PATIENT_ID }}
        onClose={vi.fn()}
      />,
    );
    const retry = await screen.findByTestId(`${D}-invoice-retry`);
    // Recorded now, it would be an advance beside an open invoice.
    expect(part('save')).toBeDisabled();
    vi.mocked(listOpenInvoices).mockResolvedValue(OPEN);
    await user.click(retry);
    expect(
      await screen.findByTestId(`${D}-invoice-${TEST_INVOICE_ID}`),
    ).toBeInTheDocument();
    // The oldest open invoice is picked, as when the read answers at once.
    await waitFor(() => expect(part('save')).toBeEnabled());
    await user.click(part('save'));
    await waitFor(() =>
      expect(receivePayment).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({ invoiceId: OPEN[0]?.id }),
        }),
      ),
    );
  });

  it('says invoices are not open to the member’s role with no Retry, and takes an advance', async () => {
    vi.mocked(listOpenInvoices).mockRejectedValue(
      new HttpError('Forbidden', 403, '/app/invoices', 'GET', {
        error: { reason: 'missing_permission' },
      }),
    );
    renderWithProviders(
      <ReceivePaymentDrawer
        open
        mode="create"
        prefill={{ patient: TEST_MONEY_PATIENT_ID }}
        onClose={vi.fn()}
      />,
    );
    expect(await screen.findByTestId(`${D}-invoice`)).toHaveTextContent(
      'This page isn’t open to your role',
    );
    expect(screen.queryByTestId(`${D}-invoice-retry`)).toBeNull();
    expect(part('save')).toBeEnabled();
  });

  it.each([
    { after: 'a rate limit', status: 429, cached: false, picked: false },
    { after: 'a rate limit on a pick', status: 429, cached: false, picked: true },
    { after: 'a lost answer over an old list', status: 0, cached: true, picked: false },
    {
      after: 'a lost answer over an old list on a pick',
      status: 0,
      cached: true,
      picked: true,
    },
  ])(
    'holds Record after $after: never an advance beside an open invoice',
    async ({ status, cached, picked }) => {
      const user = setUser();
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });
      if (cached) {
        const key = invoiceQueryKeys.every(
          useOrganizationStore.getState().organizationId,
          {
            patientId: TEST_MONEY_PATIENT_ID,
            status: ['unpaid', 'partial'],
            oldestFirst: true,
          },
        );
        queryClient.setQueryData(key, []);
        await queryClient.invalidateQueries({ queryKey: key });
      }
      vi.mocked(listOpenInvoices).mockRejectedValue(
        new HttpError(`HTTP ${status}`, status, '/app/invoices', 'GET'),
      );
      renderWithProviders(
        <ReceivePaymentDrawer
          open
          mode="create"
          prefill={picked ? {} : { patient: TEST_MONEY_PATIENT_ID }}
          onClose={vi.fn()}
        />,
        { queryClient },
      );
      if (picked) await pick(user, KAVYA);
      const retry = await screen.findByTestId(`${D}-invoice-retry`);
      expect(part('save')).toBeDisabled();
      vi.mocked(listOpenInvoices).mockResolvedValue(OPEN);
      await user.click(retry);
      await waitFor(() => expect(part('save')).toBeEnabled());
      await user.click(part('save'));
      await waitFor(() =>
        expect(receivePayment).toHaveBeenCalledWith(
          expect.objectContaining({
            input: expect.objectContaining({ invoiceId: OPEN[0]?.id }),
          }),
        ),
      );
    },
  );

  it.each([
    ['who sees some branches', true, 'Nothing due at your branch'],
    ['who sees every branch', false, 'Nothing due'],
  ])(
    'a patient with no open invoice, for someone %s (bug 72)',
    async (_who, own, words) => {
      vi.mocked(listOpenInvoices).mockResolvedValue([]);
      vi.mocked(fetchOwnBranchesOnly).mockResolvedValueOnce(own);
      renderWithProviders(
        <ReceivePaymentDrawer
          open
          mode="create"
          prefill={{ patient: TEST_MONEY_PATIENT_ID }}
          onClose={vi.fn()}
        />,
      );
      expect((await screen.findByTestId(`${D}-invoice`)).textContent).toBe(words);
    },
  );

  it('starts empty for another patient, both already read (bug 62)', async () => {
    const user = setUser();
    const receiveFrom = (patient: typeof KAVYA) => (
      <ReceivePaymentDrawer
        open
        mode="create"
        prefill={{ patient: patient.id }}
        onClose={vi.fn()}
      />
    );
    const { turnTo } = renderTurning(ROHAN, receiveFrom);
    await waitFor(() => expect(part('patient')).toHaveTextContent('Rohan Iyer'));
    turnTo(KAVYA);
    await waitFor(() => expect(part('patient')).toHaveTextContent('Kavya Mehta'));
    await user.type(part('note'), 'Kavya paid half');
    turnTo(ROHAN);
    await waitFor(() => expect(part('patient')).toHaveTextContent('Rohan Iyer'));
    expect(part('note')).toHaveValue('');
  });

  it('says so when the invoice was paid meanwhile (409 more_than_due), keeping the drawer', async () => {
    const user = setUser();
    vi.mocked(receivePayment).mockRejectedValue(conflict('more_than_due'));
    const onClose = await openForKavya();
    await user.click(part('save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(words('receive.moreThanDue')),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(part('save')).toBeInTheDocument();
  });

  it('is view only without payment:create', async () => {
    signIn(['organization:read', 'payment:read']);
    renderWithProviders(
      <ReceivePaymentDrawer open mode="create" prefill={{}} onClose={vi.fn()} />,
    );
    await screen.findByTestId(D);
    await waitFor(() => expect(screen.queryByTestId(`${D}-save`)).toBeNull());
  });
});

describe('ReceivePaymentDrawer — edit (S:1710)', () => {
  it('saves an open day’s receipt — what changed, against the read — "PAY-5 updated · change logged"', async () => {
    const user = setUser();
    const onClose = vi.fn();
    const entry = ledgerRow();
    vi.mocked(updatePayment).mockResolvedValue(ledgerRow({ amount: 200 }));
    renderWithProviders(
      <ReceivePaymentDrawer open mode="edit" entry={entry} onClose={onClose} />,
    );
    expect(await screen.findByText('Edit payment in')).toBeInTheDocument();
    expect(part('tag')).toHaveTextContent('PAY-5');
    // Its own ₹150 is back on invoice #5's ₹100 due while it is changed.
    expect(part('invoice')).toHaveTextContent('#5 · ₹250');
    expect(part('splits-total')).toHaveTextContent('Total ₹150 · due ₹250');
    const [cash] = screen.getAllByTestId(`${D}-splits-amount`);
    if (!cash) throw new Error('no cash row');
    await user.clear(cash);
    await user.type(cash, '150');
    await user.click(part('save'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(updatePayment).toHaveBeenCalledWith({
      record: entry,
      patch: {
        splits: [
          { mode: 'cash', amount: 150 },
          { mode: 'upi', amount: 50 },
        ],
        reference: 'REF9',
        note: 'At the desk',
      },
      idempotencyKey: expect.any(String),
    });
    expect(notifyMock.success).toHaveBeenCalledWith('PAY-5 updated · change logged');
  });

  it('turns view only when the day closed meanwhile (409 day_closed)', async () => {
    const user = setUser();
    const onClose = vi.fn();
    vi.mocked(updatePayment).mockRejectedValue(conflict('day_closed'));
    renderWithProviders(
      <ReceivePaymentDrawer open mode="edit" entry={ledgerRow()} onClose={onClose} />,
    );
    await screen.findByText('Edit payment in');
    await user.click(part('save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'Day closed · this can’t be saved now',
      ),
    );
    await waitFor(() => expect(screen.queryByTestId(`${D}-save`)).toBeNull());
    expect(screen.getByText('View only · the payment day is closed')).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('offers Reload on a save over a newer change (409 record_changed), and starts over on it', async () => {
    const user = setUser();
    const saved = ledgerRow({
      reference: 'SAVED',
      updatedAt: '2026-10-10T06:00:00.000Z',
    });
    vi.mocked(updatePayment).mockRejectedValueOnce(
      conflict('record_changed', 'Someone saved it since'),
    );
    vi.mocked(fetchPayment).mockResolvedValue(saved);
    renderWithProviders(
      <ReceivePaymentDrawer open mode="edit" entry={ledgerRow()} onClose={vi.fn()} />,
    );
    await screen.findByText('Edit payment in');
    await user.click(part('save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'Someone else saved this meanwhile. Reload to see their changes, then make yours again.',
        expect.objectContaining({ action: expect.anything() }),
      ),
    );
    const [, options] = notifyMock.error.mock.calls[0] as [
      string,
      { action: { onClick: () => void } },
    ];
    options.action.onClick();
    await waitFor(() => expect(part('reference')).toHaveValue('SAVED'));
    vi.mocked(updatePayment).mockResolvedValue(saved);
    await user.click(part('save'));
    await waitFor(() =>
      expect(updatePayment).toHaveBeenLastCalledWith(
        expect.objectContaining({ record: saved }),
      ),
    );
  });

  it('is view only without payment:update', async () => {
    signIn(['organization:read', 'payment:read', 'payment:create']);
    renderWithProviders(
      <ReceivePaymentDrawer open mode="edit" entry={ledgerRow()} onClose={vi.fn()} />,
    );
    await screen.findByText('Edit payment in');
    await waitFor(() => expect(screen.queryByTestId(`${D}-save`)).toBeNull());
  });
});
