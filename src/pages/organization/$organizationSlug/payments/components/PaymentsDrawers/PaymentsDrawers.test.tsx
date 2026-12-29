import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { LedgerRow } from '@/shared/api/app/payments-contracts.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { CrossRoomDialogContext } from '@/shared/hooks/useCrossRoomDialog/index.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { TEST_MONEY_PATIENT_ID } from '@/tests/utils/payments-doubles.ts';

import {
  PAYMENTS_OWNER_CODES,
  renderPaymentsRoutes,
  resetPaymentsRoutes,
} from '../../__tests__/integration/payments-test-router.tsx';
import { PaymentsDialogHost, PaymentsDrawers } from './PaymentsDrawers.tsx';

// Each drawer stands in as its name and the props it was given: this unit picks one.
const { stub } = vi.hoisted(() => ({
  stub:
    (name: string) =>
    ({ onClose, ...props }: { onClose: () => void } & Record<string, unknown>) => (
      <section aria-label={name}>
        <output data-testid={name}>{JSON.stringify(props)}</output>
        <button type="button" onClick={onClose}>
          Close {name}
        </button>
      </section>
    ),
}));
vi.mock('../ReceivePaymentDrawer/index.ts', () => ({
  ReceivePaymentDrawer: stub('receive'),
}));
vi.mock('../SendPaymentDrawer/index.ts', () => ({ SendPaymentDrawer: stub('send') }));
vi.mock('../DayCloseDrawer/index.ts', () => ({ DayCloseDrawer: stub('day-close') }));

const RHEA = TEST_MONEY_PATIENT_ID;
const props = (name: string) =>
  JSON.parse(screen.getByTestId(name).textContent ?? '{}') as unknown;
const entry = (direction: 'received' | 'paid') =>
  ({ id: 'e1', seq: 5512, direction }) as unknown as LedgerRow;

afterEach(() => resetPaymentsRoutes());

describe('PaymentsDrawers', () => {
  it('opens the drawer the dialog names', async () => {
    const onClose = vi.fn();
    const { container, rerender } = render(
      <PaymentsDrawers
        dialog={{ kind: 'receive', prefill: { patient: RHEA } }}
        onClose={onClose}
      />,
    );
    expect(props('receive')).toEqual({
      open: true,
      mode: 'create',
      prefill: { patient: RHEA },
    });
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.click(screen.getByRole('button', { name: 'Close receive' }));
    expect(onClose).toHaveBeenCalledOnce();

    rerender(
      <PaymentsDrawers
        dialog={{ kind: 'pay', prefill: { bill: 'spur_ft5aosl5u6tyxqidd2e1a' } }}
        onClose={onClose}
      />,
    );
    expect(props('send')).toEqual({
      open: true,
      mode: 'create',
      bill: 'spur_ft5aosl5u6tyxqidd2e1a',
    });

    for (const [direction, name] of [
      ['received', 'receive'],
      ['paid', 'send'],
    ] as const) {
      rerender(
        <PaymentsDrawers
          dialog={{
            kind: 'edit',
            paymentId: 'e1',
            payment: entry(direction),
            failure: null,
            readOnly: true,
          }}
          onClose={onClose}
        />,
      );
      expect(props(name)).toMatchObject({ mode: 'edit', readOnly: true });
    }
  });

  /** A payment link while its entry is not read: loading, or `failure`. */
  async function openLink(failure: LoadFailure | null) {
    const onClose = vi.fn();
    renderPaymentsRoutes('/organization/acme/payments/pending', {
      permissions: PAYMENTS_OWNER_CODES,
      pending: () => (
        <PaymentsDrawers
          dialog={{
            kind: 'edit',
            paymentId: 'e1',
            payment: undefined,
            failure,
            readOnly: false,
          }}
          onClose={onClose}
        />
      ),
    });
    return { drawer: await screen.findByTestId('payment-drawer'), onClose };
  }

  it('a payment link opens its drawer while the entry loads', async () => {
    const { drawer, onClose } = await openLink(null);
    expect(within(drawer).getByTestId('payment-drawer-title')).toHaveTextContent(
      'Payment',
    );
    expect(within(drawer).getByTestId('payment-drawer-skeleton')).toBeInTheDocument();
    await userEvent.click(within(drawer).getByTestId('payment-drawer-dismiss'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('a payment link that can’t be read says why, with "Try again" and nothing to save', async () => {
    const onRetry = vi.fn();
    const { drawer } = await openLink({ message: 'Could not load data.', onRetry });
    const failure = within(drawer).getByRole('alert');
    expect(failure).toHaveTextContent('Could not load data.');
    expect(within(drawer).queryByTestId('payment-drawer-skeleton')).toBeNull();
    expect(within(drawer).queryByTestId('payment-drawer-save')).toBeNull();
    expect(await axeForDialog(drawer)).toHaveNoViolations();
    await userEvent.click(within(failure).getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('a payment the member’s role does not open says so, with no button', async () => {
    const { drawer } = await openLink({ message: 'This page isn’t open to your role' });
    const failure = within(drawer).getByRole('alert');
    expect(failure).toHaveTextContent('This page isn’t open to your role');
    expect(within(failure).queryByRole('button')).toBeNull();
  });

  it('opens Day close only over the ledger — where its day picker is given — as it loads', async () => {
    const dialog = { kind: 'dayClose', search: { date: '2026-10-03' } } as const;
    const { rerender } = render(<PaymentsDrawers dialog={dialog} onClose={vi.fn()} />);
    expect(screen.queryByTestId('day-close')).toBeNull();
    rerender(
      <PaymentsDrawers
        dialog={dialog}
        onClose={vi.fn()}
        onDayChange={vi.fn()}
        onBranchChange={vi.fn()}
      />,
    );
    await screen.findByTestId('day-close');
    expect(props('day-close')).toMatchObject({ search: { date: '2026-10-03' } });
  });

  it('PaymentsDialogHost opens Receive over another room, from the drawer’s own route (A-P1)', async () => {
    const close = vi.fn();
    renderPaymentsRoutes('/organization/acme/payments/pending', {
      permissions: PAYMENTS_OWNER_CODES,
      pending: () => (
        <CrossRoomDialogContext.Provider
          value={{
            pathname: '/organization/acme/payments/receive',
            search: { patient: RHEA, from: 'payments/pending' },
            params: { organizationSlug: 'acme' },
            close,
          }}
        >
          <PaymentsDialogHost />
        </CrossRoomDialogContext.Provider>
      ),
    });
    await waitFor(() =>
      expect(props('receive')).toEqual({
        open: true,
        mode: 'create',
        prefill: { patient: RHEA, from: 'payments/pending' },
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Close receive' }));
    expect(close).toHaveBeenCalledOnce();
  });
});
