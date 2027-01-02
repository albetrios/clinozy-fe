import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lri } from '@/tests/utils/bidi-marks.ts';

vi.mock('@/shared/api/app/invoices-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  previewInvoice: vi.fn(),
  previewInvoiceChange: vi.fn(),
  createInvoice: vi.fn(),
  updateInvoice: vi.fn(),
  deleteInvoice: vi.fn(),
  restoreInvoice: vi.fn(),
  fetchInvoice: vi.fn(),
  fetchInvoicePresets: vi.fn(),
  fetchInvoiceTotals: vi.fn(),
  fetchAllInvoices: vi.fn(),
}));
vi.mock('@/shared/api/app/credits-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  settleCredit: vi.fn(),
}));
vi.mock('@/shared/api/app/payments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reversePayment: vi.fn(),
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAppointment: vi.fn(),
  fetchPersonAppointments: vi.fn(),
}));
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(),
  fetchAllOffers: vi.fn(),
  createOffering: vi.fn(),
}));
vi.mock('@/shared/api/app/plan-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPlan: vi.fn(),
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchTeamDirectory: vi.fn(),
}));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatient: vi.fn(),
}));
vi.mock('@/shared/api/app/contacts-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  searchContacts: vi.fn(async () => []),
  fetchRecentContacts: vi.fn(async () => []),
}));
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(),
}));
vi.mock('@/shared/api/app/treatments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listVisitTreatmentsToBill: vi.fn(),
}));
vi.mock('@/shared/api/app/medicines-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllMedicines: vi.fn(),
  fetchMedicine: vi.fn(),
  quickCreateMedicine: vi.fn(),
}));

import { HTTP } from '@/core/config/constants.ts';
import type { OrganizationPermission } from '@/core/types/permissions.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import {
  fetchAppointment,
  fetchPersonAppointments,
} from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import * as branchesApi from '@/shared/api/app/branches-api.ts';
import { settleCredit } from '@/shared/api/app/credits-api.ts';
import { fetchTeamDirectory } from '@/shared/api/app/directory-api.ts';
import {
  createInvoice,
  deleteInvoice,
  fetchAllInvoices,
  fetchInvoice,
  fetchInvoicePresets,
  fetchInvoiceTotals,
  previewInvoice,
  previewInvoiceChange,
  restoreInvoice,
  updateInvoice,
} from '@/shared/api/app/invoices-api.ts';
import type {
  InvoiceDetail,
  InvoiceInput,
  InvoicePreview,
  InvoiceRecord,
} from '@/shared/api/app/invoices-contracts.ts';
import {
  fetchAllMedicines,
  fetchMedicine,
  quickCreateMedicine,
} from '@/shared/api/app/medicines-api.ts';
import {
  createOffering,
  fetchAllOfferings,
  fetchAllOffers,
} from '@/shared/api/app/offerings-api.ts';
import { fetchPatient } from '@/shared/api/app/patients-api.ts';
import { reversePayment } from '@/shared/api/app/payments-api.ts';
import { fetchPlan } from '@/shared/api/app/plan-api.ts';
import { listVisitTreatmentsToBill } from '@/shared/api/app/treatments-api.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useSettleCredit } from '@/shared/hooks/useCredits/index.ts';
import { useInvoice } from '@/shared/hooks/useInvoices/index.ts';
import { useReversePayment } from '@/shared/hooks/usePayments/index.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { useUIStore } from '@/shared/store/useUIStore/index.ts';
import { findMyMembershipId } from '@/shared/tenancy/my-membership.ts';
import { holdPreset } from '@/tests/utils/app-preset-codes.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import {
  INVOICE_TEST_BRANCHES,
  INVOICE_TEST_OFFERINGS,
  INVOICE_TEST_OFFERS,
  INVOICE_TEST_TEAM,
  invoiceDetail,
  invoicePreview,
  TEST_CONSULTATION_ID,
  TEST_DOCTOR_ID,
  TEST_LHR_ID,
  TEST_PEEL_ID,
  TEST_PEEL_OFFER_ID,
} from '@/tests/utils/invoice-doubles.ts';
import { medicineRow } from '@/tests/utils/medical-doubles.ts';
import { patientRecord } from '@/tests/utils/patient-doubles.ts';
import {
  creditRow,
  invoiceRecord,
  ledgerRow,
  TEST_INVOICE_ID,
  TEST_MONEY_AUTHOR_ID,
  TEST_MONEY_BRANCH_ID,
  TEST_MONEY_CONTACT_ID,
  TEST_MONEY_PATIENT_ID,
} from '@/tests/utils/payments-doubles.ts';
import { renderTurning } from '@/tests/utils/render-turning.tsx';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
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

const { printMock } = vi.hoisted(() => ({ printMock: vi.fn() }));
vi.mock('@/shared/components/PrintTemplate/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  printDocument: printMock,
}));

import { InvoiceDrawer } from './InvoiceDrawer.tsx';

/** 10:00 on 10 Oct, clinic time. */
const NOW = new Date('2026-10-10T04:30:00Z');

/** Glycolac Cream in the store: ₹162 (the API's rupees), three in stock. */
const GLYCOLAC = medicineRow({
  id: 'med_glycolac0000000000000',
  name: 'Glycolac Cream',
  mrp: 162,
  stock: 3,
  nearExpiryDiscountPct: 0,
});

/** The Medical room's write, as New sale hands it in (`POST /app/medical-sales`). */
const saleWrite = { create: vi.fn() };

/** Every money code an Owner holds, the lowest price and New offering among them. */
const OWNER_CODES: readonly OrganizationPermission[] = [
  'organization:read',
  'payment:read',
  'payment:create',
  'payment:update',
  'payment:delete',
  'offering:lower_price:read',
  'offering:create',
];

function setUser() {
  return userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
}

/** The member holding the `role` preset's codes. */
function asRole(role: Role) {
  holdPreset(role);
}

/** The test member signed in to the organization with these clinozy-be codes. */
function signIn(codes: readonly OrganizationPermission[] = OWNER_CODES) {
  signInTestMember();
  useOrganizationStore.getState().setPermissions([...codes]);
  useUIStore.setState({ previewRole: null });
}

function renderCreate(
  prefill: {
    patientId?: string;
    type?: 'clinic' | 'consultation';
    copyOf?: InvoiceDetail;
    appointmentId?: string;
  } = {},
  sale = false,
) {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  const view = renderWithProviders(
    <InvoiceDrawer
      mode="create"
      open
      sale={sale ? saleWrite : undefined}
      prefill={prefill}
      onClose={onClose}
      onCreated={onCreated}
    />,
  );
  return { ...view, onCreated, onClose };
}

function renderEdit(detail: InvoiceDetail = invoiceDetail()) {
  const onSaved = vi.fn();
  const onDeleted = vi.fn();
  renderWithProviders(
    <InvoiceDrawer
      mode="edit"
      open
      detail={detail}
      onClose={vi.fn()}
      onSaved={onSaved}
      onDeleted={onDeleted}
    />,
  );
  return { detail, onSaved, onDeleted };
}

const panel = () => screen.findByTestId('invoice-drawer');

/** Add a line through the quick line: type it, then ↵. */
async function quickAdd(user: ReturnType<typeof setUser>, text: string) {
  // The drawer opens on "Patient & team"; the quick line sits in the Items step.
  if (!screen.queryByTestId('invoice-drawer-quick-line-input')) {
    await user.click(await screen.findByTestId('invoice-drawer-step-items-trigger'));
  }
  const line = await screen.findByTestId('invoice-drawer-quick-line-input');
  await user.click(line);
  await user.type(line, text);
  await screen.findByTestId('invoice-drawer-quick-line-option');
  await user.keyboard('{Enter}');
}

const totals = (cell: 'subtotal' | 'discount-gst' | 'bill' | 'due') =>
  screen.getByTestId(`invoice-drawer-totals-${cell}`);

/** The totals' caption: where the server's preview stands. */
const previewStatus = () => screen.getByTestId('invoice-drawer-totals-status');

/** A refusal as clinozy-be answers it. */
function refusal(status: number, error: Record<string, unknown>) {
  return new HttpError('refused', status, '/app/invoices', 'POST', { error });
}

/** The server's billed rate of each offering today: Research Peel with its ₹149.50-off offer. */
const BILLED: Readonly<Record<string, { rate: number; gstPct: number; name: string }>> = {
  [TEST_PEEL_ID]: { rate: 1650.5, gstPct: 18, name: 'Research Peel' },
  [TEST_LHR_ID]: { rate: 4800, gstPct: 18, name: 'LHR Full Face' },
  [TEST_CONSULTATION_ID]: { rate: 500, gstPct: 0, name: 'Consultation' },
};

/** The server's preview of a bill — its lines priced as the live stack prices them. */
function serverPreview(input: InvoiceInput, overrides: Partial<InvoicePreview> = {}) {
  return invoicePreview(
    input.items.map((line) => {
      const billed = BILLED[line.offeringId] ?? { rate: 0, gstPct: 0, name: '' };
      return {
        id: line.id,
        offeringId: line.offeringId,
        name: billed.name,
        qty: line.qty,
        rate: billed.rate,
        gstPct: billed.gstPct,
        discountPct: Math.round(line.discountPct * 100) / 100,
        offerIds: line.offeringId === TEST_PEEL_ID ? [TEST_PEEL_OFFER_ID] : [],
        sessionsTotal: line.offeringId === TEST_LHR_ID ? 7 * line.qty : line.qty,
      };
    }),
    overrides,
  );
}

/** What a new invoice's save answers: invoice #6 as the server saved the input. */
function savedOf(input: InvoiceInput, seq = 6) {
  const preview = serverPreview(input);
  const invoice = invoiceRecord({
    id: 'invc_new000000000000000000',
    seq,
    number: `2026-27/000${seq}`,
    type: input.type,
    total: preview.total,
    paid: input.paidNow.reduce((sum, split) => sum + split.amount, 0),
    due: preview.total - input.paidNow.reduce((sum, split) => sum + split.amount, 0),
    items: [],
  });
  return { detail: invoiceDetail(invoice), planLinked: 0 };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  viewport.tier = 'desktop';
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  printMock.mockReset();
  saleWrite.create.mockReset();
  vi.mocked(fetchAllMedicines).mockResolvedValue([GLYCOLAC]);
  vi.mocked(fetchMedicine).mockResolvedValue(GLYCOLAC);
  vi.mocked(quickCreateMedicine).mockImplementation(async ({ name }) =>
    medicineRow({
      id: 'med_quick00000000000000000',
      name,
      mrp: 0,
      stock: 0,
      isQuick: true,
    }),
  );
  vi.spyOn(branchesApi, 'fetchActiveBranches').mockResolvedValue(INVOICE_TEST_BRANCHES);
  vi.mocked(fetchAllOfferings).mockResolvedValue(INVOICE_TEST_OFFERINGS);
  vi.mocked(fetchAllOffers).mockResolvedValue(INVOICE_TEST_OFFERS);
  vi.mocked(fetchTeamDirectory).mockResolvedValue(INVOICE_TEST_TEAM);
  vi.mocked(findMyMembershipId).mockResolvedValue(TEST_MONEY_AUTHOR_ID);
  vi.mocked(fetchPlan).mockResolvedValue({ suggestions: [], planTotal: 0 });
  vi.mocked(listVisitTreatmentsToBill).mockReset().mockResolvedValue([]);
  vi.mocked(fetchAllInvoices).mockReset().mockResolvedValue([]);
  bookVisit({ type: 'treatment' });
  vi.mocked(fetchInvoicePresets).mockResolvedValue({
    packages: [],
    lastByType: {},
    recentTeamIds: [],
  });
  vi.mocked(fetchInvoiceTotals).mockResolvedValue({ due: 0, paid: 0 });
  vi.mocked(fetchPatient).mockResolvedValue(
    patientRecord({
      id: TEST_MONEY_PATIENT_ID,
      contactId: TEST_MONEY_CONTACT_ID,
      name: 'Kavya Mehta',
      firstName: 'Kavya',
      lastName: 'Mehta',
      phone: '+919825005865',
    }),
  );
  vi.mocked(previewInvoice).mockImplementation(async (input) => serverPreview(input));
  vi.mocked(previewInvoiceChange).mockImplementation(async ({ invoice }) =>
    serverPreview(
      {
        type: 'consultation',
        branchId: invoice.branchId,
        contactId: invoice.contactId,
        teamIds: [],
        items: invoice.items.map((line) => ({
          id: line.id,
          offeringId: line.offeringId ?? '',
          qty: line.qty,
          discountPct: line.discountPct,
          suggestionId: null,
          treatmentIds: [],
        })),
        overallDiscount: 0,
        date: invoice.date,
        remark: null,
        prescriptionId: null,
        paidNow: [],
      },
      { type: invoice.type, paid: invoice.paid, due: invoice.total - invoice.paid },
    ),
  );
  vi.mocked(createInvoice).mockImplementation(async ({ input }) => savedOf(input));
  vi.mocked(updateInvoice).mockImplementation(async ({ invoice }) => ({
    detail: invoiceDetail(invoice),
    planLinked: 0,
  }));
  vi.mocked(deleteInvoice).mockResolvedValue(undefined);
  vi.mocked(restoreInvoice).mockResolvedValue(invoiceRecord());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useUIStore.setState({ previewRole: null });
  useOrganizationStore.getState().clearOrganization();
});

describe('InvoiceDrawer — New invoice on clinozy-be (KICKOFF §6.9)', () => {
  it('opens 840px wide with the header, the type switch, three steps and the totals', async () => {
    signIn();
    renderCreate();
    const drawer = await panel();
    expect(drawer).toHaveClass('md:w-[min(840px,calc(100vw-56px))]');
    expect(within(drawer).getByTestId('invoice-drawer-title')).toHaveTextContent(
      'New invoice',
    );
    const types = within(drawer).getByRole('radiogroup', { name: 'Type' });
    expect(
      within(types)
        .getAllByRole('radio')
        .map((radio) => [radio.textContent, radio.getAttribute('aria-checked')]),
    ).toEqual([
      // No Medical: a medical bill is the Medical room's New sale (MD28).
      ['Clinic', 'true'],
      ['Consultation', 'false'],
    ]);
    for (const step of ['party', 'items', 'payment']) {
      expect(within(drawer).getByTestId(`invoice-drawer-step-${step}`)).toBeVisible();
    }
    expect(within(drawer).getByTestId('invoice-drawer-badges')).toHaveTextContent(
      'ClinicBill ₹0Draft',
    );
    expect(totals('bill')).toHaveTextContent('₹0');
    expect(within(drawer).getByTestId('invoice-drawer-save')).toHaveTextContent(
      'Create clinic invoice',
    );
    // Nothing to price yet: no preview is asked.
    expect(previewInvoice).not.toHaveBeenCalled();
    expect(await axeForDialog(drawer)).toHaveNoViolations();
  });

  it('reads the URL’s patient: their name in the summary, their contact on the bill', async () => {
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    const drawer = await panel();
    await waitFor(() =>
      expect(within(drawer).getByTestId('invoice-drawer-footer')).toHaveTextContent(
        'Clinic · Kavya Mehta · 0 items',
      ),
    );
    expect(fetchPatient).toHaveBeenCalledWith(TEST_MONEY_PATIENT_ID);
  });

  it('prices a line on the server as it is typed — rate, GST, final, totals — and names the offer', async () => {
    const user = setUser();
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await quickAdd(user, 'peel 2 10%');
    const row = within(screen.getByTestId('invoice-drawer-items-row'));
    expect(row.getByRole('spinbutton', { name: 'Qty' })).toHaveValue('2');
    expect(row.getByRole('textbox', { name: 'Disc %' })).toHaveValue('10');
    // ₹1,650.50 (₹1,800 less the ₹149.50 offer) × 2, 10% off, 18% GST on top.
    await waitFor(() => expect(totals('bill')).toHaveTextContent('₹3,505.66'));
    expect(row.getByText('₹1,650.50')).toBeInTheDocument();
    expect(row.getByText('18%')).toBeInTheDocument();
    expect(row.getByRole('textbox', { name: 'Final' })).toHaveValue('3505.66');
    expect(totals('subtotal')).toHaveTextContent('₹3,301');
    expect(totals('discount-gst')).toHaveTextContent('−₹330.10 · +₹534.76');
    expect(previewStatus()).toHaveAttribute('data-status', 'ready');
    expect(notifyMock.info).toHaveBeenCalledWith('Peel week applied to Research Peel');
    // The preview is the bill without "Paid now", the patient's contact on it.
    expect(vi.mocked(previewInvoice).mock.lastCall?.[0]).toMatchObject({
      type: 'clinic',
      branchId: TEST_MONEY_BRANCH_ID,
      contactId: TEST_MONEY_CONTACT_ID,
      items: [{ id: null, offeringId: TEST_PEEL_ID, qty: 2, discountPct: 10 }],
      paidNow: [],
    });
    expect(screen.getByTestId('invoice-drawer-badges')).toHaveTextContent(
      '₹3,505.66 due',
    );
  });

  it('turns a typed Final into the line’s discount, which the server then prices', async () => {
    const user = setUser();
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID, type: 'consultation' });
    await quickAdd(user, 'consult 1');
    const row = within(screen.getByTestId('invoice-drawer-items-row'));
    await waitFor(() =>
      expect(row.getByRole('textbox', { name: 'Final' })).toHaveValue('500'),
    );
    const final = row.getByRole('textbox', { name: 'Final' });
    await user.clear(final);
    await user.type(final, '400');
    await user.tab();
    expect(row.getByRole('textbox', { name: 'Disc %' })).toHaveValue('20');
    await waitFor(() => expect(totals('bill')).toHaveTextContent('₹400'));
  });

  it('marks a line under its lowest price, naming the price, and keeps the save from going', async () => {
    const user = setUser();
    signIn();
    vi.mocked(previewInvoice).mockImplementation(async (input) => {
      if (input.items.some((line) => line.discountPct > 0)) {
        throw refusal(400, {
          reason: 'below_lowest_price',
          errors: [
            {
              field: 'items/0',
              message: 'Research Peel is below its lowest price of 1500',
            },
          ],
        });
      }
      return serverPreview(input);
    });
    const { onCreated } = renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await quickAdd(user, 'peel 1 50%');
    await waitFor(() =>
      expect(previewStatus()).toHaveAttribute('data-status', 'refused'),
    );
    const row = within(screen.getByTestId('invoice-drawer-items-row'));
    expect(row.getByRole('textbox', { name: 'Final' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(
      row.getByText('Below the lowest price ₹1,500 for Research Peel'),
    ).toBeInTheDocument();
    expect(totals('bill')).toHaveTextContent('—');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    expect(notifyMock.warning).toHaveBeenCalledWith(
      'Research Peel is below its lowest price ₹1,500 · raise the final price',
    );
    expect(createInvoice).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('names no floor to a member who may not see the lowest price', async () => {
    const user = setUser();
    signIn(OWNER_CODES.filter((code) => code !== 'offering:lower_price:read'));
    vi.mocked(previewInvoice).mockRejectedValue(
      refusal(400, {
        reason: 'below_lowest_price',
        errors: [{ field: 'items/0', message: 'below' }],
      }),
    );
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await quickAdd(user, 'peel 1 50%');
    await waitFor(() =>
      expect(previewStatus()).toHaveAttribute('data-status', 'refused'),
    );
    expect(screen.queryByText(/₹1,500/)).toBeNull();
    expect(
      within(screen.getByTestId('invoice-drawer-items-row')).getByText(
        /^Below the lowest price for /,
      ),
    ).toBeInTheDocument();
  });

  it('asks for a patient, then a line, before anything is sent', async () => {
    const user = setUser();
    signIn();
    const { onCreated } = renderCreate();
    await panel();
    await user.click(screen.getByTestId('invoice-drawer-save'));
    expect(notifyMock.warning).toHaveBeenLastCalledWith('Pick a patient');
    expect(onCreated).not.toHaveBeenCalled();
  });

  // QA-04's pattern: an Items step left empty read "Complete" beside "Not filled yet".
  it('flags an Items step left empty — "Add at least one item" in red, never done', async () => {
    const user = setUser();
    signIn();
    renderCreate();
    await panel();
    await user.click(screen.getByTestId('invoice-drawer-step-party-next'));
    await user.click(screen.getByTestId('invoice-drawer-step-items-next'));
    const items = screen.getByTestId('invoice-drawer-step-items');
    expect(items).toHaveAttribute('data-status', 'missing');
    const head = screen.getByTestId('invoice-drawer-step-items-trigger');
    expect(head).toHaveTextContent('Add at least one item');
    expect(head).not.toHaveTextContent('Complete');
  });

  it('refuses "Paid now" above the server’s bill', async () => {
    const user = setUser();
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID, type: 'consultation' });
    await quickAdd(user, 'consult 1');
    await waitFor(() => expect(totals('bill')).toHaveTextContent('₹500'));
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    await user.type(screen.getByRole('textbox', { name: 'Amount' }), '900');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    expect(notifyMock.warning).toHaveBeenCalledWith(
      'Paid ₹900 is more than the bill ₹500',
    );
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it('creates the invoice with "Full" paid now — one receipt, in rupees — then Payment received', async () => {
    const user = setUser();
    signIn();
    const { onCreated } = renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await quickAdd(user, 'peel 1');
    await waitFor(() => expect(totals('bill')).toHaveTextContent('₹1,947.59'));
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    await user.click(screen.getByTestId('invoice-drawer-payment-fill-full'));
    expect(totals('due')).toHaveTextContent('₹0');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    // Money from a patient turns the drawer into Payment received (feat-payment-celebration
    // D9): "Clinic invoice #6 created" moves to its footer, and Done hands the invoice over.
    expect(await screen.findByTestId('payment-received-amount')).toHaveTextContent(
      '₹1,947.59 received',
    );
    expect(screen.getByTestId('payment-received-outcome')).toHaveTextContent(
      `Invoice ${lri('#6')} paid in full`,
    );
    expect(screen.getByTestId('invoice-drawer-summary')).toHaveTextContent(
      'Clinic invoice #6 created',
    );
    expect(onCreated).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('invoice-drawer-done'));
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(createInvoice).toHaveBeenCalledWith({
      input: expect.objectContaining({
        type: 'clinic',
        branchId: TEST_MONEY_BRANCH_ID,
        contactId: TEST_MONEY_CONTACT_ID,
        teamIds: [TEST_MONEY_AUTHOR_ID],
        items: [
          {
            id: null,
            offeringId: TEST_PEEL_ID,
            qty: 1,
            discountPct: 0,
            description: '',
            suggestionId: null,
            treatmentIds: [],
          },
        ],
        overallDiscount: 0,
        date: '2026-10-10',
        paidNow: [{ mode: 'upi', amount: 1947.59 }],
      }),
      idempotencyKey: expect.any(String),
    });
    expect(notifyMock.success).not.toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(
      expect.objectContaining({ seq: 6, type: 'clinic', planLinked: 0 }),
    );
  });

  // Bug 193: the page after the save says what the SAVED bill still needs — never the preview's.
  describe('Payment received says what the saved bill still needs (bug 193)', () => {
    /** The consultation's ₹500, less the overall discount — as the server prices it. */
    const discounted = (input: InvoiceInput) => 500 - input.overallDiscount;

    it('clears a discount and saves at once (Ctrl+Enter): "₹100 still due", saved once', async () => {
      const user = setUser();
      signIn();
      vi.mocked(previewInvoice).mockImplementation(async (input) =>
        serverPreview(input, { total: discounted(input), due: discounted(input) }),
      );
      vi.mocked(createInvoice).mockImplementation(async ({ input }) => {
        const paid = input.paidNow.reduce((sum, split) => sum + split.amount, 0);
        const saved = savedOf(input);
        return {
          ...saved,
          detail: invoiceDetail({
            ...saved.detail.invoice,
            total: discounted(input),
            paid,
            due: discounted(input) - paid,
          }),
        };
      });
      renderCreate({ patientId: TEST_MONEY_PATIENT_ID, type: 'consultation' });
      await quickAdd(user, 'consult 1');
      await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
      const discount = screen.getByTestId('invoice-drawer-overall-discount');
      await user.type(discount, '100');
      await waitFor(() => expect(totals('bill')).toHaveTextContent('₹400'));
      await user.click(screen.getByTestId('invoice-drawer-payment-fill-full'));
      expect(totals('due')).toHaveTextContent('₹0');

      // The discount cleared and saved in the same breath: the ₹400 preview still shows.
      await user.clear(discount);
      await user.keyboard('{Control>}{Enter}{/Control}');

      expect(await screen.findByTestId('payment-received-outcome')).toHaveTextContent(
        `₹100 still due on invoice ${lri('#6')}`,
      );
      expect(createInvoice).toHaveBeenCalledTimes(1);
      expect(vi.mocked(createInvoice).mock.lastCall?.[0].input).toMatchObject({
        overallDiscount: 0,
        paidNow: [{ mode: 'upi', amount: 400 }],
      });
    });

    it('reads "Saving…" while the save waits for the preview, and Esc does not close it', async () => {
      const user = setUser();
      signIn();
      let answer: () => void = () => undefined;
      let held = false;
      vi.mocked(previewInvoice).mockImplementation(async (input) => {
        const preview = serverPreview(input, {
          total: discounted(input),
          due: discounted(input),
        });
        // The preview of the cleared discount comes only when the test says so.
        if (input.overallDiscount === 0 && input.items.length > 0 && held) {
          await new Promise<void>((resolve) => {
            answer = resolve;
          });
        }
        return preview;
      });
      const { onClose } = renderCreate({
        patientId: TEST_MONEY_PATIENT_ID,
        type: 'consultation',
      });
      await quickAdd(user, 'consult 1');
      await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
      const discount = screen.getByTestId('invoice-drawer-overall-discount');
      await user.type(discount, '100');
      await waitFor(() => expect(totals('bill')).toHaveTextContent('₹400'));
      held = true;
      await user.click(screen.getByTestId('invoice-drawer-payment-fill-full'));
      await user.clear(discount);
      await user.keyboard('{Control>}{Enter}{/Control}');

      await waitFor(() =>
        expect(screen.getByTestId('invoice-drawer-save')).toHaveTextContent('Saving…'),
      );
      await user.keyboard('{Escape}');
      expect(onClose).not.toHaveBeenCalled();
      expect(createInvoice).not.toHaveBeenCalled();

      answer();
      expect(await screen.findByTestId('payment-received-outcome')).toHaveTextContent(
        `₹100 still due on invoice ${lri('#6')}`,
      );
      expect(createInvoice).toHaveBeenCalledTimes(1);
    });

    it('a price raised on the server while the drawer was open: the saved bill’s due', async () => {
      const user = setUser();
      signIn();
      // The preview read ₹500; the owner raised the fee to ₹590 before the save.
      vi.mocked(createInvoice).mockImplementation(async ({ input }) => {
        const saved = savedOf(input);
        return {
          ...saved,
          detail: invoiceDetail({
            ...saved.detail.invoice,
            total: 590,
            paid: 500,
            due: 90,
          }),
        };
      });
      renderCreate({ patientId: TEST_MONEY_PATIENT_ID, type: 'consultation' });
      await quickAdd(user, 'consult 1');
      await waitFor(() => expect(totals('bill')).toHaveTextContent('₹500'));
      await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
      await user.click(screen.getByTestId('invoice-drawer-payment-fill-full'));
      expect(totals('due')).toHaveTextContent('₹0');
      await user.click(screen.getByTestId('invoice-drawer-save'));

      expect(await screen.findByTestId('payment-received-outcome')).toHaveTextContent(
        `₹90 still due on invoice ${lri('#6')}`,
      );
    });
  });

  it('sends the overall discount in rupees and shows the server’s figures for it', async () => {
    const user = setUser();
    signIn();
    vi.mocked(previewInvoice).mockImplementation(async (input) =>
      serverPreview(input, input.overallDiscount > 0 ? { total: 400, due: 400 } : {}),
    );
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID, type: 'consultation' });
    await quickAdd(user, 'consult 1');
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    await user.type(screen.getByTestId('invoice-drawer-overall-discount'), '100');
    await waitFor(() => expect(totals('bill')).toHaveTextContent('₹400'));
    expect(vi.mocked(previewInvoice).mock.lastCall?.[0]).toMatchObject({
      overallDiscount: 100,
    });
  });

  it('says in its own words why the server refused "Paid now" (409 more_than_due)', async () => {
    const user = setUser();
    signIn();
    vi.mocked(createInvoice).mockRejectedValue(
      refusal(409, { reason: 'more_than_due', detail: 'More than due' }),
    );
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID, type: 'consultation' });
    await quickAdd(user, 'consult 1');
    await waitFor(() => expect(totals('bill')).toHaveTextContent('₹500'));
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith('Paid now is more than the bill'),
    );
    expect(screen.getByTestId('invoice-drawer-step-payment')).toHaveAttribute(
      'data-status',
      'open',
    );
  });

  it('puts a line the save is refused for on its row (400 below_lowest_price, items/<n>)', async () => {
    const user = setUser();
    signIn();
    vi.mocked(createInvoice).mockRejectedValue(
      refusal(400, {
        type: 'validation_error',
        reason: 'below_lowest_price',
        errors: [
          {
            field: 'items/0',
            message: 'Research Peel is below its lowest price of 1500',
          },
        ],
      }),
    );
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await quickAdd(user, 'peel 1');
    await waitFor(() => expect(previewStatus()).toHaveAttribute('data-status', 'ready'));
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('invoice-drawer-items-row')).getByRole('textbox', {
          name: 'Disc %',
        }),
      ).toHaveAttribute('aria-invalid', 'true'),
    );
  });

  it('clears the items on a switch of type, and lists a consultation’s offerings only', async () => {
    const user = setUser();
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await quickAdd(user, 'peel 1');
    await user.click(screen.getByTestId('invoice-drawer-type-consultation'));
    expect(screen.getByTestId('invoice-drawer-save')).toHaveTextContent(
      'Create consultation invoice',
    );
    expect(
      within(screen.getByTestId('invoice-drawer-items-row')).queryByText('Research Peel'),
    ).toBeNull();
    const line = screen.getByTestId('invoice-drawer-quick-line-input');
    await user.click(line);
    const options = await screen.findAllByTestId('invoice-drawer-quick-line-option');
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('Consultation'),
    ]);
  });

  it('is view only for a member without payment:create, and asks for no preview', async () => {
    signIn(['organization:read', 'payment:read']);
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    const drawer = await panel();
    await waitFor(() =>
      expect(drawer).toHaveTextContent('View only · your role can’t change this'),
    );
    expect(within(drawer).queryByTestId('invoice-drawer-save')).toBeNull();
    expect(previewInvoice).not.toHaveBeenCalled();
  });

  it('offers "New offering" in a line’s picker only with offering:create', async () => {
    const user = setUser();
    signIn(OWNER_CODES.filter((code) => code !== 'offering:create'));
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await user.click(await screen.findByTestId('invoice-drawer-step-items-trigger'));
    await user.click(await screen.findByTestId('invoice-drawer-items-item'));
    await screen.findByRole('listbox');
    expect(screen.queryByText('New offering')).toBeNull();
    expect(createOffering).not.toHaveBeenCalled();
  });
});

describe('InvoiceDrawer — Quick fill on clinozy-be', () => {
  it('repeats the patient’s last invoice — its offerings, quantities, discounts and team', async () => {
    const user = setUser();
    signIn();
    vi.mocked(fetchInvoicePresets).mockResolvedValue({
      packages: [{ offeringId: TEST_LHR_ID }],
      lastByType: {
        clinic: {
          id: 'invc_last00000000000000000',
          seq: 4,
          type: 'clinic',
          items: [
            {
              ...invoiceRecord().items[0]!,
              offeringId: TEST_PEEL_ID,
              qty: 2,
              discountPct: 5,
              name: 'Research Peel',
            },
          ],
          teamIds: [TEST_DOCTOR_ID],
        },
      },
      recentTeamIds: [TEST_DOCTOR_ID],
    });
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await user.click(await screen.findByTestId('invoice-drawer-quick-fill-repeat'));
    await user.click(screen.getByTestId('invoice-drawer-step-items-trigger'));
    const row = within(await screen.findByTestId('invoice-drawer-items-row'));
    expect(row.getByText('Research Peel')).toBeInTheDocument();
    expect(row.getByRole('spinbutton', { name: 'Qty' })).toHaveValue('2');
    expect(row.getByRole('textbox', { name: 'Disc %' })).toHaveValue('5');
    // The package she holds: another unit of it.
    await user.click(
      screen.getByTestId(`invoice-drawer-quick-fill-package-${TEST_LHR_ID}`),
    );
    expect(
      within(screen.getByTestId('invoice-drawer-items-row')).getByText('LHR Full Face'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('invoice-drawer-badges')).toHaveTextContent(
        'Covers 7 sessions',
      ),
    );
  });

  it('bills a plan row with its agreed price as the discount, the row linked', async () => {
    const user = setUser();
    signIn();
    vi.mocked(fetchPlan).mockResolvedValue({
      planTotal: 1320.4,
      suggestions: [
        {
          id: 'osug_peel0000000000000000',
          offeringId: TEST_PEEL_ID,
          name: 'Research Peel',
          quantity: 1,
          price: 1320.4,
          status: 'accepted',
          reason: null,
          sourceLabel: 'Patient file',
          suggestedById: null,
          invoicedQuantity: 0,
          isFullyInvoiced: false,
          isBelowLowestPrice: false,
          createdAt: '2026-10-01T05:00:00.000Z',
          updatedAt: '2026-10-01T05:00:00.000Z',
        },
      ],
    });
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await user.click(
      await screen.findByTestId(
        'invoice-drawer-quick-fill-plan-osug_peel0000000000000000',
      ),
    );
    await user.click(screen.getByTestId('invoice-drawer-step-items-trigger'));
    const row = within(await screen.findByTestId('invoice-drawer-items-row'));
    // ₹1,320.40 of the ₹1,650.50 billed today: 20% off.
    expect(row.getByRole('textbox', { name: 'Disc %' })).toHaveValue('20');
    await waitFor(() =>
      expect(vi.mocked(previewInvoice).mock.lastCall?.[0].items).toEqual([
        expect.objectContaining({
          offeringId: TEST_PEEL_ID,
          suggestionId: 'osug_peel0000000000000000',
          discountPct: 20,
        }),
      ]),
    );
  });
});

/** The visit "Create invoice from visit" bills (D156). */
const VISIT_ID = 'appt_kavya0000000000000000';

/** The visit the drawer bills: the patient's booking of today, checked in. */
function bookVisit(overrides: Partial<AppointmentRow> = {}) {
  const visit = appointmentRow({
    id: VISIT_ID,
    contactId: TEST_MONEY_CONTACT_ID,
    patientId: TEST_MONEY_PATIENT_ID,
    branchId: TEST_MONEY_BRANCH_ID,
    date: '2026-10-10',
    createdAt: '2026-10-08T08:00:00.000Z',
    status: 'checked_in',
    checkedInAt: '2026-10-10T04:00:00.000Z',
    ...overrides,
  });
  vi.mocked(fetchAppointment).mockReset().mockResolvedValue(visit);
  vi.mocked(fetchPersonAppointments).mockReset().mockResolvedValue([visit]);
}

/** A session done at the visit, of `offeringId`, still to bill (`is_billed` false). */
function sessionToBill(id: string, offeringId: string, name: string): TreatmentRecord {
  return {
    id,
    patientId: TEST_MONEY_PATIENT_ID,
    appointmentId: VISIT_ID,
    offeringId,
    name,
    template: 'skin',
    performedAt: '2026-10-10T04:00:00.000Z',
    doctorId: TEST_DOCTOR_ID,
    therapistId: null,
    bodyParts: ['face'],
    sessionNumber: 1,
    parameters: {},
    remark: null,
    aftercareCall: 'none',
    packageId: null,
    isBilled: false,
    status: 'done',
    reversedReason: null,
    reversedAt: null,
    latestCheckIn: null,
    createdAt: '2026-10-10T04:00:00.000Z',
    updatedAt: '2026-10-10T04:00:00.000Z',
  };
}

describe('InvoiceDrawer — Create invoice from visit (?appointment=, D156)', () => {
  it('bills the visit’s sessions still to bill — one line per offering, enough units, each carrying them', async () => {
    signIn();
    vi.mocked(listVisitTreatmentsToBill).mockResolvedValue([
      sessionToBill('trt_peelone00000000000000', TEST_PEEL_ID, 'Research Peel'),
      sessionToBill('trt_peeltwo00000000000000', TEST_PEEL_ID, 'Research Peel'),
      sessionToBill('trt_lhrone000000000000000', TEST_LHR_ID, 'LHR Full Face'),
    ]);
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID, appointmentId: VISIT_ID });

    await waitFor(() =>
      expect(listVisitTreatmentsToBill).toHaveBeenCalledWith(
        TEST_MONEY_PATIENT_ID,
        VISIT_ID,
      ),
    );
    // Two single sessions of the peel bill two units; the seven-session package covers its one.
    await waitFor(() =>
      expect(vi.mocked(previewInvoice).mock.lastCall?.[0].items).toEqual([
        expect.objectContaining({
          offeringId: TEST_PEEL_ID,
          qty: 2,
          treatmentIds: ['trt_peelone00000000000000', 'trt_peeltwo00000000000000'],
        }),
        expect.objectContaining({
          offeringId: TEST_LHR_ID,
          qty: 1,
          treatmentIds: ['trt_lhrone000000000000000'],
        }),
      ]),
    );
  });

  it('reads no sessions without a visit', async () => {
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await panel();
    expect(listVisitTreatmentsToBill).not.toHaveBeenCalled();
    expect(fetchAppointment).not.toHaveBeenCalled();
  });

  const PEEL_SESSION = sessionToBill(
    'trt_peelone00000000000000',
    TEST_PEEL_ID,
    'Research Peel',
  );
  const visitDrawer = (type?: 'clinic' | 'consultation') =>
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID, appointmentId: VISIT_ID, type });
  const previewed = () => vi.mocked(previewInvoice).mock.lastCall?.[0];
  const FEE_LINE = expect.objectContaining({
    offeringId: TEST_CONSULTATION_ID,
    qty: 1,
    discountPct: 0,
    treatmentIds: [],
  });
  const PEEL_LINE = expect.objectContaining({
    offeringId: TEST_PEEL_ID,
    qty: 1,
    treatmentIds: [PEEL_SESSION.id],
  });

  it('opens on the treatment with its price (fix-visit-bill bug 3, D25)', async () => {
    signIn();
    vi.mocked(listVisitTreatmentsToBill).mockResolvedValue([PEEL_SESSION]);
    visitDrawer();
    const drawer = await panel();
    await waitFor(() => expect(previewed()?.items).toEqual([PEEL_LINE]));
    expect(drawer).toHaveTextContent('Research Peel');
    await waitFor(() => expect(drawer).toHaveTextContent('Bill ₹1,947'));
  });

  it('adds the booked consultation after the sessions, named on a clinic invoice', async () => {
    signIn();
    bookVisit({ type: 'consultation' });
    vi.mocked(listVisitTreatmentsToBill).mockResolvedValue([PEEL_SESSION]);
    const user = setUser();
    visitDrawer();
    await waitFor(() => expect(previewed()?.items).toEqual([PEEL_LINE, FEE_LINE]));
    expect(previewed()?.type).toBe('clinic');
    await user.click(await screen.findByTestId('invoice-drawer-step-items-trigger'));
    expect(await screen.findByTestId('invoice-drawer-items')).toHaveTextContent(
      'Consultation',
    );
  });

  it('bills the consultation alone on a consultation invoice, saved once', async () => {
    signIn();
    bookVisit({ type: 'consultation' });
    const user = setUser();
    const { onCreated } = visitDrawer('consultation');
    await waitFor(() => expect(previewed()?.items).toEqual([FEE_LINE]));
    await waitFor(() => expect(totals('bill')).toHaveTextContent('500'));
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(vi.mocked(createInvoice).mock.lastCall?.[0].input).toMatchObject({
      type: 'consultation',
      items: [FEE_LINE],
    });
  });

  it('turns a consultation invoice into a clinic one when a session is there too', async () => {
    signIn();
    bookVisit({ type: 'consultation' });
    vi.mocked(listVisitTreatmentsToBill).mockResolvedValue([PEEL_SESSION]);
    visitDrawer('consultation');
    await waitFor(() => expect(previewed()?.items).toEqual([PEEL_LINE, FEE_LINE]));
    expect(previewed()?.type).toBe('clinic');
  });

  it('leaves out a consultation another bill has', async () => {
    signIn();
    bookVisit({ type: 'consultation' });
    vi.mocked(fetchAllInvoices).mockResolvedValue([invoiceRecord()]);
    vi.mocked(listVisitTreatmentsToBill).mockResolvedValue([PEEL_SESSION]);
    visitDrawer();
    await waitFor(() => expect(previewed()?.items).toEqual([PEEL_LINE]));
  });

  it('waits for the consultation, and leaves a line added meanwhile as it is', async () => {
    signIn();
    bookVisit({ type: 'consultation' });
    vi.mocked(listVisitTreatmentsToBill).mockResolvedValue([PEEL_SESSION]);
    let answer: (rows: []) => void = vi.fn();
    vi.mocked(fetchAllInvoices).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = setUser();
    visitDrawer();
    await quickAdd(user, 'lhr');
    await waitFor(() =>
      expect(previewed()?.items).toEqual([
        expect.objectContaining({ offeringId: TEST_LHR_ID }),
      ]),
    );
    const asked = vi.mocked(previewInvoice).mock.calls.length;
    answer([]);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(vi.mocked(previewInvoice).mock.calls).toHaveLength(asked);
  });

  it('still bills the sessions for a member who may not read the booking', async () => {
    signIn();
    vi.mocked(fetchAppointment).mockRejectedValue(
      refusal(403, { reason: 'missing_permission' }),
    );
    vi.mocked(listVisitTreatmentsToBill).mockResolvedValue([PEEL_SESSION]);
    visitDrawer();
    await waitFor(() => expect(previewed()?.items).toEqual([PEEL_LINE]));
  });

  it('creates nothing when the consultation was billed meanwhile, until its line goes', async () => {
    signIn();
    bookVisit({ type: 'consultation' });
    const user = setUser();
    const { onCreated } = visitDrawer('consultation');
    await waitFor(() => expect(previewed()?.items).toEqual([FEE_LINE]));
    await waitFor(() => expect(totals('bill')).toHaveTextContent('500'));
    vi.mocked(createInvoice).mockClear();
    vi.mocked(fetchAllInvoices).mockResolvedValue([invoiceRecord()]);
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'A treatment on this invoice was billed meanwhile · remove it and save again',
      ),
    );
    expect(createInvoice).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
    expect(await screen.findByTestId('invoice-drawer-items')).toHaveTextContent(
      'Consultation',
    );
  });

  it('says nothing was saved when the consultation cannot be read again', async () => {
    signIn();
    bookVisit({ type: 'consultation' });
    const user = setUser();
    visitDrawer('consultation');
    await waitFor(() => expect(previewed()?.items).toEqual([FEE_LINE]));
    await waitFor(() => expect(totals('bill')).toHaveTextContent('500'));
    vi.mocked(createInvoice).mockClear();
    vi.mocked(fetchAllInvoices).mockRejectedValue(
      new HttpError('offline', 0, '/app/invoices', 'GET'),
    );
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'Couldn’t save · connection dropped. Everything you entered is still here.',
        expect.objectContaining({ id: 'invoice-save-failed' }),
      ),
    );
    expect(createInvoice).not.toHaveBeenCalled();
  });
});

describe('InvoiceDrawer — Edit invoice on clinozy-be', () => {
  it('opens a saved invoice with its number, the server’s figures, Print and — with payment:delete — Delete', async () => {
    const user = setUser();
    signIn();
    renderEdit();
    const drawer = await panel();
    expect(within(drawer).getByTestId('invoice-drawer-title')).toHaveTextContent(
      'Edit invoice',
    );
    expect(within(drawer).getByTestId('invoice-drawer-tag')).toHaveTextContent('#5');
    expect(within(drawer).queryByRole('radiogroup', { name: 'Type' })).toBeNull();
    expect(within(drawer).getByTestId('invoice-drawer-delete')).toBeInTheDocument();
    // The stored lines' preview: ₹500 billed, ₹400 paid, ₹100 due.
    await waitFor(() => expect(totals('due')).toHaveTextContent('₹100'));
    expect(previewInvoiceChange).toHaveBeenCalled();
    // Closed, the Payment step peeks at what is paid and due — no "Paid now" on a saved invoice.
    const payment = within(drawer).getByTestId('invoice-drawer-step-payment');
    expect(payment).toHaveTextContent('Paid ₹400 · due ₹100');
    expect(payment).not.toHaveTextContent('Quick fill');
    await user.click(within(drawer).getByTestId('invoice-drawer-step-payment-trigger'));
    expect(screen.getByTestId('invoice-drawer-paid-now')).toHaveTextContent(
      'Paid ₹400 · due ₹100',
    );
    expect(screen.queryByTestId('invoice-drawer-payment-fill')).toBeNull();
    await user.click(within(drawer).getByTestId('invoice-drawer-quick-fill-print'));
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(await axeForDialog(drawer)).toHaveNoViolations();
  });

  it('heads a bill whose money was given back Refunded or Part refunded, not Fully paid (bug 197)', async () => {
    signIn();
    const base = vi.mocked(previewInvoiceChange).getMockImplementation()!;
    // The server: paid + refunded = total, nothing due (D93).
    vi.mocked(previewInvoiceChange).mockImplementation(async (args) => ({
      ...(await base(args)),
      due: 0,
    }));
    const refunded = invoiceRecord({ paid: 0, refunded: 500, due: 0, status: 'paid' });
    const { unmount } = renderWithProviders(
      <InvoiceDrawer
        mode="edit"
        open
        detail={invoiceDetail(refunded)}
        onClose={vi.fn()}
      />,
    );
    const badges = () => screen.getByTestId('invoice-drawer-badges');
    await waitFor(() => expect(previewInvoiceChange).toHaveBeenCalled());
    await waitFor(() => expect(badges()).toHaveTextContent('Refunded'));
    expect(badges()).not.toHaveTextContent('Fully paid');
    unmount();
    renderEdit(
      invoiceDetail(invoiceRecord({ paid: 400, refunded: 100, due: 0, status: 'paid' })),
    );
    await waitFor(() => expect(badges()).toHaveTextContent('Part refunded'));
  });

  it('names what a refund gave back in the Payment step’s Paid, closed and open (bug 197)', async () => {
    const user = setUser();
    signIn();
    const base = vi.mocked(previewInvoiceChange).getMockImplementation()!;
    vi.mocked(previewInvoiceChange).mockImplementation(async (args) => ({
      ...(await base(args)),
      due: 0,
    }));
    renderEdit(
      invoiceDetail(invoiceRecord({ paid: 400, refunded: 100, due: 0, status: 'paid' })),
    );
    const drawer = await panel();
    const payment = within(drawer).getByTestId('invoice-drawer-step-payment');
    await waitFor(() =>
      expect(payment).toHaveTextContent('Paid ₹400 · refunded ₹100 · due ₹0'),
    );
    await user.click(within(drawer).getByTestId('invoice-drawer-step-payment-trigger'));
    expect(screen.getByTestId('invoice-drawer-paid-now')).toHaveTextContent(
      'Paid ₹400 · refunded ₹100 · due ₹0',
    );
  });

  it('reopened after a refund or its undo, heads it Refunded, then Fully paid — never a cached preview’s Paid (bug 197)', async () => {
    signIn();
    const base = vi.mocked(previewInvoiceChange).getMockImplementation()!;
    // The server: the change preview reads the invoice as stored — paid + refunded = total (D93).
    vi.mocked(previewInvoiceChange).mockImplementation(async (args) => ({
      ...(await base(args)),
      refunded: args.invoice.refunded,
      due: 0,
    }));
    let stored = invoiceRecord({ paid: 500, refunded: 0, due: 0, status: 'paid' });
    const bumped = (changes: Partial<InvoiceRecord>) => ({
      ...stored,
      ...changes,
      updatedAt: new Date(Date.parse(stored.updatedAt) + 60_000).toISOString(),
    });
    vi.mocked(fetchInvoice).mockImplementation(async () => invoiceDetail(stored));
    vi.mocked(settleCredit).mockImplementation(async () => {
      stored = bumped({ paid: 0, refunded: 500 });
      return {
        credit: creditRow(),
        amount: 500,
        paymentSeq: 7,
        invoiceSeq: 5,
        creditNoteSeq: 1,
      };
    });
    vi.mocked(reversePayment).mockImplementation(async () => {
      stored = bumped({ paid: 500, refunded: 0 });
      return ledgerRow();
    });
    const writes: {
      settle?: ReturnType<typeof useSettleCredit>;
      reverse?: ReturnType<typeof useReversePayment>;
      setOpen?: (open: boolean) => void;
    } = {};
    // The room's read of the invoice behind Edit invoice, and the refund and its undo as the
    // rooms run them; the app's cache keeps a read five minutes (`HTTP.STALE_TIME`).
    function Room() {
      const [open, setOpen] = useState(true);
      writes.setOpen = setOpen;
      writes.settle = useSettleCredit();
      writes.reverse = useReversePayment();
      const read = useInvoice(TEST_INVOICE_ID);
      if (!(open && read.data)) return null;
      return <InvoiceDrawer mode="edit" open detail={read.data} onClose={vi.fn()} />;
    }
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: HTTP.STALE_TIME } },
    });
    renderWithProviders(<Room />, { queryClient });
    const reopenAfter = async (write: () => Promise<unknown>) => {
      act(() => writes.setOpen!(false));
      await waitFor(() => expect(screen.queryByTestId('invoice-drawer')).toBeNull());
      await act(write);
      act(() => writes.setOpen!(true));
    };
    const badges = () => screen.getByTestId('invoice-drawer-badges');
    const payment = () => screen.getByTestId('invoice-drawer-step-payment');
    await waitFor(() => expect(badges()).toHaveTextContent('Fully paid'));
    expect(payment()).toHaveTextContent('Paid ₹500 · due ₹0');

    await reopenAfter(() =>
      writes.settle!.mutateAsync({
        credit: creditRow(),
        settlement: {
          action: 'give_back',
          branchId: TEST_MONEY_BRANCH_ID,
          splits: [{ mode: 'cash', amount: 500 }],
        },
      }),
    );
    await waitFor(() =>
      expect(payment()).toHaveTextContent('Paid ₹0 · refunded ₹500 · due ₹0'),
    );
    expect(badges()).toHaveTextContent('Refunded');
    expect(badges()).not.toHaveTextContent('Part refunded');
    expect(previewInvoiceChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        invoice: expect.objectContaining({ paid: 0, refunded: 500 }),
      }),
    );

    await reopenAfter(() =>
      writes.reverse!.mutateAsync({ id: 'pay_refund', reason: 'Mistake' }),
    );
    await waitFor(() => expect(payment()).toHaveTextContent('Paid ₹500 · due ₹0'));
    expect(badges()).toHaveTextContent('Fully paid');
  });

  it('saves what changed with the invoice as read: "Invoice #5 saved"', async () => {
    const user = setUser();
    signIn();
    const { detail, onSaved } = renderEdit();
    await panel();
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    const remark = screen.getByTestId('invoice-drawer-remark');
    await user.clear(remark);
    await user.type(remark, 'Second sitting next week');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(updateInvoice).toHaveBeenCalledWith({
      invoice: detail.invoice,
      input: expect.objectContaining({
        remark: 'Second sitting next week',
        items: [expect.objectContaining({ id: detail.invoice.items[0]?.id, qty: 1 })],
        paidNow: [],
      }),
      idempotencyKey: expect.any(String),
    });
    expect(notifyMock.success).toHaveBeenCalledWith('Invoice #5 saved');
  });

  it('edits a line’s description under its row — preloaded, and cleared on save', async () => {
    const user = setUser();
    signIn();
    const saved = invoiceRecord();
    const { detail, onSaved } = renderEdit(
      invoiceDetail(
        invoiceRecord({
          items: [{ ...saved.items[0]!, description: '+2 sessions free' }],
        }),
      ),
    );
    await panel();
    if (!screen.queryByTestId('invoice-drawer-items-note')) {
      await user.click(screen.getByTestId('invoice-drawer-step-items-trigger'));
    }
    const description = await screen.findByTestId('invoice-drawer-items-note');
    expect(description).toHaveValue('+2 sessions free');
    expect(description).toHaveAttribute('maxLength', '280');
    expect(description.closest('label')).toHaveTextContent('Description');
    await user.clear(description);
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(updateInvoice).toHaveBeenCalledWith({
      invoice: detail.invoice,
      input: expect.objectContaining({
        items: [
          expect.objectContaining({ id: detail.invoice.items[0]?.id, description: '' }),
        ],
      }),
      idempotencyKey: expect.any(String),
    });
  });

  it('offers Reload when someone saved the invoice first (409 record_changed) and starts over on theirs', async () => {
    const user = setUser();
    signIn();
    vi.mocked(updateInvoice).mockRejectedValueOnce(
      new HttpError('stale', 409, '/app/invoices', 'PATCH', {
        error: { reason: 'record_changed', detail: 'Changed by Nisha Shah' },
      }),
    );
    const fresh = invoiceDetail(
      invoiceRecord({ remark: 'Saved by Nisha', updatedAt: '2026-10-10T05:00:00.000Z' }),
    );
    vi.mocked(fetchInvoice).mockResolvedValue(fresh);
    renderEdit();
    await panel();
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    await user.type(screen.getByTestId('invoice-drawer-remark'), ' · mine');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'Someone else saved this meanwhile. Reload to see their changes, then make yours again.',
        expect.objectContaining({ action: expect.objectContaining({ label: 'Reload' }) }),
      ),
    );
    const call = notifyMock.error.mock.calls.find(([, options]) => options?.action);
    call?.[1].action.onClick();
    await waitFor(() =>
      expect(screen.getByTestId('invoice-drawer-remark')).toHaveValue('Saved by Nisha'),
    );
    expect(fetchInvoice).toHaveBeenCalledWith(TEST_INVOICE_ID);
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(updateInvoice).toHaveBeenCalledTimes(2));
    expect(vi.mocked(updateInvoice).mock.lastCall?.[0].invoice).toBe(fresh.invoice);
  });

  it('says why a change is refused in its own words (409 below_paid)', async () => {
    const user = setUser();
    signIn();
    vi.mocked(updateInvoice).mockRejectedValue(
      refusal(409, { reason: 'below_paid', detail: 'Below paid' }),
    );
    renderEdit();
    await panel();
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    await user.type(screen.getByTestId('invoice-drawer-remark'), ' again');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'The bill can’t go below what is already paid',
      ),
    );
  });

  it('says the same thing in the preview and the save toast when a refunded bill can’t drop (409 below_paid)', async () => {
    const user = setUser();
    signIn();
    const belowPaid = refusal(409, {
      reason: 'below_paid',
      detail: 'The bill can’t go below what is paid — refund with a credit note first',
    });
    vi.mocked(previewInvoiceChange).mockRejectedValue(belowPaid);
    vi.mocked(updateInvoice).mockRejectedValue(belowPaid);
    // ₹400 kept and ₹100 given back with a credit note: the server's floor is ₹500 (B16).
    renderEdit(
      invoiceDetail(invoiceRecord({ paid: 400, refunded: 100, due: 0, status: 'paid' })),
    );
    await panel();
    const words =
      'Money was refunded on this bill · it can’t go below the ₹500 that came in, refunds included';
    await waitFor(() => expect(previewStatus()).toHaveAttribute('data-status', 'failed'));
    expect(previewStatus()).toHaveTextContent(words);
    expect(previewStatus()).not.toHaveTextContent('credit note first');
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    await user.type(screen.getByTestId('invoice-drawer-remark'), ' again');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledWith(words));
  });

  it('is view only for a member without payment:update — its figures as saved, no preview', async () => {
    signIn(['organization:read', 'payment:read']);
    renderEdit();
    const drawer = await panel();
    await waitFor(() =>
      expect(
        within(drawer).getByText('View only · your role can’t change this'),
      ).toBeVisible(),
    );
    expect(within(drawer).queryByTestId('invoice-drawer-save')).toBeNull();
    expect(within(drawer).queryByTestId('invoice-drawer-delete')).toBeNull();
    expect(totals('due')).toHaveTextContent('₹100');
    expect(previewInvoiceChange).not.toHaveBeenCalled();
    // Printing is a read: it stays.
    expect(within(drawer).getByTestId('invoice-drawer-quick-fill-print')).toBeVisible();
  });

  it('reads only a settled invoice (a payment on a closed day), saying why', async () => {
    signIn();
    renderEdit(invoiceDetail(invoiceRecord({ isSettled: true })));
    const drawer = await panel();
    expect(within(drawer).getByTestId('invoice-drawer-notice')).toHaveTextContent(
      'Settled · a payment on this invoice falls on a closed day, so it can’t change',
    );
    expect(within(drawer).queryByTestId('invoice-drawer-save')).toBeNull();
    expect(within(drawer).queryByTestId('invoice-drawer-delete')).toBeNull();
  });

  it('reads only a Medical sale’s invoice — Medical changes it', async () => {
    signIn();
    renderEdit(invoiceDetail(invoiceRecord({ type: 'medical', patientId: null })));
    const drawer = await panel();
    expect(within(drawer).getByTestId('invoice-drawer-notice')).toHaveTextContent(
      'A Medical sale’s invoice · change it from Medical',
    );
    expect(within(drawer).queryByTestId('invoice-drawer-quick-line-input')).toBeNull();
    expect(within(drawer).queryByTestId('invoice-drawer-delete')).toBeNull();
  });

  it('deletes with a reason and brings it back from the toast’s Undo', async () => {
    const user = setUser();
    signIn();
    const { onDeleted } = renderEdit();
    await user.click(await screen.findByTestId('invoice-drawer-delete'));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('radio', { name: /mistake/i }));
    await user.click(within(confirm).getByRole('button', { name: /delete/i }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(deleteInvoice).toHaveBeenCalledWith({
      invoiceId: TEST_INVOICE_ID,
      reason: 'mistake',
      note: null,
    });
    const [message, options] = notifyMock.undo.mock.calls[0] ?? [];
    expect(message).toBe('Invoice #5 deleted');
    options.onUndo();
    await waitFor(() =>
      expect(restoreInvoice).toHaveBeenCalledWith(TEST_INVOICE_ID, expect.any(String)),
    );
  });

  it('keeps an invoice with money on it, saying why, the confirm closed (409 invoice_paid)', async () => {
    const user = setUser();
    signIn();
    vi.mocked(deleteInvoice).mockRejectedValue(
      refusal(409, { reason: 'invoice_paid', detail: 'Paid' }),
    );
    const { onDeleted } = renderEdit();
    await user.click(await screen.findByTestId('invoice-drawer-delete'));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('radio', { name: /mistake/i }));
    await user.click(within(confirm).getByRole('button', { name: /delete/i }));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'This invoice has money paid or a credit note · it can’t be deleted',
      ),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(onDeleted).not.toHaveBeenCalled();
    expect(notifyMock.undo).not.toHaveBeenCalled();
  });

  it('names and prices a consultation line on a saved clinic invoice', async () => {
    signIn();
    const user = setUser();
    renderEdit(invoiceDetail(invoiceRecord({ type: 'clinic' })));
    await user.click(await screen.findByTestId('invoice-drawer-step-items-trigger'));
    const items = await screen.findByTestId('invoice-drawer-items');
    expect(items).toHaveTextContent('Consultation');
    await waitFor(() => expect(items).toHaveTextContent('500'));
  });
});

describe('InvoiceDrawer — Copy invoice (patient-file.md:43)', () => {
  it('opens a copy as a new invoice of today — its lines without their ids — and saves it as one', async () => {
    const user = setUser();
    signIn();
    const source = invoiceDetail(
      invoiceRecord({ remark: 'Second sitting', teamIds: [TEST_DOCTOR_ID] }),
    );
    const { onCreated } = renderCreate({ copyOf: source });
    const drawer = await panel();
    expect(within(drawer).getByTestId('invoice-drawer-title')).toHaveTextContent(
      'New invoice',
    );
    expect(within(drawer).queryByTestId('invoice-drawer-tag')).toBeNull();
    await waitFor(() => expect(totals('bill')).toHaveTextContent('₹500'));
    expect(totals('due')).toHaveTextContent('₹500');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(createInvoice).toHaveBeenCalledWith({
      input: expect.objectContaining({
        type: 'consultation',
        contactId: TEST_MONEY_CONTACT_ID,
        teamIds: [TEST_DOCTOR_ID],
        items: [expect.objectContaining({ id: null, offeringId: TEST_CONSULTATION_ID })],
        remark: 'Second sitting',
        date: '2026-10-10',
        paidNow: [],
      }),
      idempotencyKey: expect.any(String),
    });
    expect(notifyMock.success).toHaveBeenCalledWith('Copied as #6');
  });
});

describe('InvoiceDrawer — Medical sale (§6.7, §6.9)', () => {
  it('locks the type to Medical: "New sale", Customer, Prescribed by, no switch', async () => {
    renderCreate({}, true);
    const drawer = await panel();
    expect(within(drawer).getByTestId('invoice-drawer-title')).toHaveTextContent(
      'New sale',
    );
    expect(
      within(drawer).getByText('Medical invoice · stock updates by earliest expiry'),
    ).toBeVisible();
    expect(within(drawer).queryByRole('radiogroup', { name: 'Type' })).toBeNull();
    expect(within(drawer).getByText('Customer')).toBeInTheDocument();
    expect(within(drawer).getByText('Prescribed by')).toBeInTheDocument();
    expect(within(drawer).getByTestId('invoice-drawer-save')).toHaveTextContent(
      'Create medical invoice',
    );
    expect(await axeForDialog(drawer)).toHaveNoViolations();
  });

  it('lets a member with Medical but no Payments make a New sale, never a clinic invoice', async () => {
    signIn(['organization:read', 'medicine:read', 'medicine:create', 'medicine:update']);
    const sale = renderCreate({}, true);
    const drawer = await panel();
    expect(within(drawer).getByTestId('invoice-drawer-save')).toBeInTheDocument();
    expect(drawer).not.toHaveTextContent('View only · your role can’t change this');
    sale.unmount();
    renderCreate();
    const invoice = await panel();
    expect(invoice).toHaveTextContent('View only · your role can’t change this');
  });

  it('bills four peels when only a package’s name has a 4 (bug 52)', async () => {
    const [peel] = INVOICE_TEST_OFFERINGS;
    if (!peel) throw new Error('no offering');
    vi.mocked(fetchAllOfferings).mockResolvedValue([
      { ...peel, id: 'off_package00000000000000', name: 'Peel package of 4' },
      ...INVOICE_TEST_OFFERINGS,
    ]);
    const user = setUser();
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await quickAdd(user, 'research peel 4');
    const row = await screen.findByTestId('invoice-drawer-items-row');
    expect(row).toHaveTextContent('Research Peel');
    expect(screen.getByTestId('invoice-drawer-items-qty')).toHaveValue('4');
    await quickAdd(user, 'peel package 4');
    const [, second] = await screen.findAllByTestId('invoice-drawer-items-row');
    expect(second).toHaveTextContent('Peel package of 4');
    expect(screen.getAllByTestId('invoice-drawer-items-qty')[1]).toHaveValue('1');
  });

  it('adds a medicine the store lacks as a quick draft (Q-M4) — from the line and from Browse', async () => {
    const user = setUser();
    signIn();
    asRole('pharmacist');
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID }, true);
    await user.click(await screen.findByTestId('invoice-drawer-step-items-trigger'));
    const line = await screen.findByTestId('invoice-drawer-quick-line-input');
    await user.type(line, 'azel cream 2');
    await user.click(await screen.findByTestId('invoice-drawer-quick-line-typed'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        'Azel Cream added · set MRP later in Stock',
      ),
    );
    expect(quickCreateMedicine).toHaveBeenCalledWith(
      { name: 'Azel Cream' },
      expect.any(String),
    );
    await waitFor(() =>
      expect(screen.getByTestId('invoice-drawer-items-row')).toHaveTextContent(
        'Azel Cream',
      ),
    );
    expect(screen.getByTestId('invoice-drawer-items-qty')).toHaveValue('2');

    // Browse's inline "New medicine name" adds one more, on the next row.
    await user.click(screen.getByTestId('invoice-drawer-quick-line-browse'));
    const browse = await screen.findByTestId('invoice-drawer-quick-line-browse-panel');
    const name = within(browse).getByTestId('invoice-drawer-quick-line-browse-new');
    expect(name).toHaveAttribute('placeholder', 'New medicine name');
    await user.type(name, 'Derma gel{Enter}');
    await waitFor(() =>
      expect(screen.getAllByTestId('invoice-drawer-items-row')).toHaveLength(2),
    );
    expect(quickCreateMedicine).toHaveBeenCalledTimes(2);
  });

  it('never offers a medicine on a clinic invoice — none read, none listed, none to add (MD28)', async () => {
    const user = setUser();
    signIn();
    asRole('admin');
    vi.mocked(fetchAllMedicines).mockClear();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    await user.click(await screen.findByTestId('invoice-drawer-step-items-trigger'));
    await user.type(
      await screen.findByTestId('invoice-drawer-quick-line-input'),
      'glycolac',
    );
    expect(await screen.findByTestId('invoice-drawer-quick-line-no-match')).toBeVisible();
    expect(screen.queryByTestId('invoice-drawer-quick-line-typed')).toBeNull();
    await user.click(screen.getByTestId('invoice-drawer-quick-line-browse'));
    const browse = await screen.findByTestId('invoice-drawer-quick-line-browse-panel');
    expect(browse).not.toHaveTextContent('Glycolac Cream');
    expect(
      within(browse).queryByTestId('invoice-drawer-quick-line-browse-new'),
    ).toBeNull();
    expect(fetchAllMedicines).not.toHaveBeenCalled();
  });

  it('bills a medicine at its MRP with no GST on top (D45), and refuses more than the stock', async () => {
    const user = setUser();
    signIn();
    asRole('pharmacist');
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID }, true);
    await quickAdd(user, 'glycolac 4');
    const row = within(screen.getByTestId('invoice-drawer-items-row'));
    expect(row.getByText('0%')).toBeInTheDocument();
    expect(totals('bill')).toHaveTextContent('₹648');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    expect(notifyMock.warning).toHaveBeenCalledWith('Only 3 of Glycolac Cream in stock');
    expect(saleWrite.create).not.toHaveBeenCalled();
  });

  it('bills packs with different MRPs each at its own, and says how many go at which (bug 66)', async () => {
    const user = setUser();
    signIn();
    asRole('pharmacist');
    const batch = GLYCOLAC.batches[0]!;
    const twoPrices = {
      ...GLYCOLAC,
      stock: 12,
      stockParts: { sellable: 12, expired: 0, nearExpiry: 0 },
      batches: [
        { ...batch, id: 'mbt_old', qty: 2, mrp: 100 },
        { ...batch, id: 'mbt_new', qty: 10, mrp: 120 },
      ],
    };
    vi.mocked(fetchAllMedicines).mockResolvedValue([twoPrices]);
    vi.mocked(fetchMedicine).mockResolvedValue(twoPrices);
    saleWrite.create.mockResolvedValue({
      invoiceId: 'invc_sale97900000000000000',
      seq: 979,
    });
    const { onCreated } = renderCreate({ patientId: TEST_MONEY_PATIENT_ID }, true);
    await waitFor(() =>
      expect(screen.getByTestId('invoice-drawer-customer')).toHaveTextContent(
        'Kavya Mehta',
      ),
    );
    await quickAdd(user, 'glycolac 3 10%');
    expect(
      screen.getAllByTestId('invoice-line-pack-rate').map((rate) => rate.textContent),
    ).toEqual(['2 × ₹100', '1 × ₹120']);
    expect(totals('subtotal')).toHaveTextContent('₹320');
    expect(totals('bill')).toHaveTextContent('₹288');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(saleWrite.create).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [{ medicineId: GLYCOLAC.id, qty: 3, discountPct: 10, description: null }],
      }),
    );
  });

  it('takes 12.5% off the whole sale as typed, never 100% (bug 91)', async () => {
    const user = setUser();
    signIn();
    asRole('pharmacist');
    saleWrite.create.mockResolvedValue({
      invoiceId: 'invc_sale97700000000000000',
      seq: 977,
    });
    const { onCreated } = renderCreate({ patientId: TEST_MONEY_PATIENT_ID }, true);
    await waitFor(() =>
      expect(screen.getByTestId('invoice-drawer-customer')).toHaveTextContent(
        'Kavya Mehta',
      ),
    );
    await quickAdd(user, 'glycolac 2');
    const before = Number(totals('bill').textContent?.replace(/[^\d.]/g, ''));
    await user.click(screen.getByTestId('invoice-drawer-step-payment-trigger'));
    const discount = await screen.findByTestId('invoice-drawer-overall-discount');
    await user.clear(discount);
    await user.type(discount, '12.5');
    expect(discount).toHaveValue('12.5');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(saleWrite.create).toHaveBeenCalledWith(
      expect.objectContaining({ overallDiscount: (before * 12.5) / 100 }),
    );
  });

  it('saves through the Medical room’s write: the buyer’s contact, each medicine — no rate (MD19)', async () => {
    const user = setUser();
    signIn();
    asRole('pharmacist');
    saleWrite.create.mockResolvedValue({
      invoiceId: 'invc_sale97800000000000000',
      seq: 978,
    });
    const { onCreated } = renderCreate({ patientId: TEST_MONEY_PATIENT_ID }, true);
    await waitFor(() =>
      expect(screen.getByTestId('invoice-drawer-customer')).toHaveTextContent(
        'Kavya Mehta',
      ),
    );
    await quickAdd(user, 'glycolac 2');
    await user.click(screen.getByTestId('invoice-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(saleWrite.create).toHaveBeenCalledWith(
      expect.objectContaining({
        contactId: TEST_MONEY_CONTACT_ID,
        items: [{ medicineId: GLYCOLAC.id, qty: 2, discountPct: 0, description: null }],
        overallDiscount: 0,
        memberIds: [TEST_MONEY_AUTHOR_ID],
      }),
    );
    expect(onCreated).toHaveBeenCalledWith({
      invoiceId: 'invc_sale97800000000000000',
      seq: 978,
      type: 'medical',
      planLinked: 0,
      total: null,
      due: null,
    });
    expect(notifyMock.success).toHaveBeenCalledWith('Medical invoice #978 created');
    expect(createInvoice).not.toHaveBeenCalled();
  });
});
describe('InvoiceDrawer — another patient while it is open (bug 62)', () => {
  it('starts a new invoice, nothing typed for the last patient left', async () => {
    const user = setUser();
    signIn();
    const billFor = (patientId: string) => (
      <InvoiceDrawer
        mode="create"
        open
        prefill={{ patientId }}
        onClose={vi.fn()}
        onCreated={vi.fn()}
      />
    );
    const { turnTo } = renderTurning(TEST_MONEY_PATIENT_ID, billFor);
    await panel();
    await quickAdd(user, 'peel 1');
    expect(await screen.findAllByTestId('invoice-drawer-items-row')).toHaveLength(1);
    turnTo('pat_bharat000000000000000');
    await panel();
    expect(screen.queryAllByTestId('invoice-drawer-items-row')).toHaveLength(0);
  });
});
describe('InvoiceDrawer — phone (below md)', () => {
  it('fills the screen, the item rows wrapping without their heads', async () => {
    viewport.tier = 'phone';
    const user = setUser();
    signIn();
    renderCreate({ patientId: TEST_MONEY_PATIENT_ID });
    const drawer = await panel();
    await quickAdd(user, 'peel 1');
    expect(within(drawer).queryByTestId('invoice-drawer-items-header')).toBeNull();
    expect(within(drawer).getByTestId('invoice-drawer-close')).toBeInTheDocument();
    expect(await axeForDialog(drawer)).toHaveNoViolations();
  });
});
