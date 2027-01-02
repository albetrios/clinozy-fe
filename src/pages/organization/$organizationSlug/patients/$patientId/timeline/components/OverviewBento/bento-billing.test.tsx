import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Role } from '@/shared/api/app/app-schema.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import { useSettleCredit } from '@/shared/hooks/useCredits/index.ts';
import { useReversePayment } from '@/shared/hooks/usePayments/index.ts';
import { patientFile, patientRecord } from '@/tests/utils/patient-doubles.ts';
import {
  creditRow,
  invoiceRecord,
  ledgerRow,
  TEST_MONEY_BRANCH_ID,
} from '@/tests/utils/payments-doubles.ts';

import {
  renderInPatientFile,
  resetPatientFile,
} from '../../../__tests__/integration/patient-file-test-router.tsx';
import { BillingBentoCard } from './bento-billing.tsx';

vi.mock('@/shared/api/app/invoices-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listInvoices: vi.fn(),
  fetchInvoiceTotals: vi.fn(),
}));
vi.mock('@/shared/api/app/credits-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  settleCredit: vi.fn(),
}));
vi.mock('@/shared/api/app/payments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reversePayment: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), undo: vi.fn() },
}));

import { settleCredit } from '@/shared/api/app/credits-api.ts';
import { fetchInvoiceTotals, listInvoices } from '@/shared/api/app/invoices-api.ts';
import { reversePayment } from '@/shared/api/app/payments-api.ts';

/** Invoice #78 (2026-27/0046): ₹5,500 paid in cash — before and after its credit note (D93). */
const PAID = invoiceRecord({
  id: 'invc_refunded00000000000',
  seq: 78,
  type: 'clinic',
  total: 5500,
  paid: 5500,
  due: 0,
  status: 'paid',
});
const REFUNDED: InvoiceRecord = { ...PAID, paid: 0, refunded: 5500 };
const PART_REFUNDED = invoiceRecord({
  id: 'invc_partrefund000000000',
  seq: 79,
  type: 'clinic',
  total: 5500,
  paid: 4500,
  refunded: 1000,
  due: 0,
  status: 'paid',
});

function answer(rows: InvoiceRecord[]) {
  vi.mocked(listInvoices).mockResolvedValue({
    rows,
    next: null,
    total: rows.length,
    totals: null,
  });
}

/** The refund (Give back on a credit) and its undo (reverse the refund), as the rooms run them. */
function MoneyWrites() {
  const settle = useSettleCredit();
  const reverse = useReversePayment();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          settle.mutate({
            credit: creditRow(),
            settlement: {
              action: 'give_back',
              branchId: TEST_MONEY_BRANCH_ID,
              splits: [{ mode: 'cash', amount: 5500 }],
            },
          })
        }
      >
        refund
      </button>
      <button
        type="button"
        onClick={() => reverse.mutate({ id: 'pay_refund', reason: 'Mistake' })}
      >
        undo refund
      </button>
    </>
  );
}

function openCard(role: Role = 'admin') {
  return renderInPatientFile(
    <>
      <BillingBentoCard
        onOpen={null}
        onNew={null}
        onInvoice={() => undefined}
        onCollect={null}
      />
      <MoneyWrites />
    </>,
    {
      role,
      masked: false,
      section: 'timeline',
      file: patientFile({ patient: patientRecord() }),
    },
  );
}

const rows = () => screen.findAllByTestId('overview-card-billing-row');

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchInvoiceTotals).mockResolvedValue({ due: 0, paid: 4500, count: 2 });
});
afterEach(() => resetPatientFile());

describe('BillingBentoCard — a refunded bill (bug 197)', () => {
  it.each(['owner', 'front_desk', 'accountant', 'doctor'] as const)(
    'reads Refunded, Part refunded and Paid from the invoice alone — the same for a %s',
    async (role) => {
      answer([REFUNDED, PART_REFUNDED, { ...PAID, id: 'invc_plainpaid00000000000' }]);
      openCard(role);
      const [refunded, partRefunded, paid] = await rows();
      expect(within(refunded!).getByText('Refunded')).toBeInTheDocument();
      expect(within(partRefunded!).getByText('Part refunded')).toBeInTheDocument();
      expect(within(paid!).getByText('Paid')).toBeInTheDocument();
    },
  );

  it('says Refunded once the refund is written, and Paid again once it is undone — no stale word', async () => {
    const user = userEvent.setup();
    answer([PAID]);
    openCard();
    expect(within((await rows())[0]!).getByText('Paid')).toBeInTheDocument();

    answer([REFUNDED]);
    vi.mocked(settleCredit).mockResolvedValue({
      credit: creditRow(),
      amount: 5500,
      paymentSeq: 7,
      invoiceSeq: 78,
      creditNoteSeq: 1,
    });
    await user.click(screen.getByRole('button', { name: 'refund' }));
    await waitFor(async () =>
      expect(within((await rows())[0]!).getByText('Refunded')).toBeInTheDocument(),
    );

    answer([PAID]);
    vi.mocked(reversePayment).mockResolvedValue(ledgerRow({ kind: 'refund' }));
    await user.click(screen.getByRole('button', { name: 'undo refund' }));
    await waitFor(async () =>
      expect(within((await rows())[0]!).getByText('Paid')).toBeInTheDocument(),
    );
  });
});
