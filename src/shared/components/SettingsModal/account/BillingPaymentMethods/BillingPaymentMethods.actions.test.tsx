import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BillingPaymentMethod } from '@/shared/api/billing-contracts.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const { api, toast } = vi.hoisted(() => ({
  api: {
    listBillingPaymentMethods: vi.fn(),
    createPaymentMethodSetup: vi.fn(),
    makeDefaultPaymentMethod: vi.fn(),
    removePaymentMethod: vi.fn(),
  },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/shared/api/billing-api.ts', () => api);
vi.mock('@/shared/notify/index.ts', () => ({ notify: toast }));
vi.mock('@/shared/billing/stripe-config.ts', () => ({ isStripeEnabled: () => true }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => vi.fn(),
}));
vi.mock('@/shared/components/StripePaymentForm/index.ts', () => ({
  StripePaymentForm: ({ onComplete }: { onComplete: () => void }) => (
    <button type="button" onClick={onComplete} data-testid="stripe-save">
      save
    </button>
  ),
}));

import { BillingPaymentMethods } from './BillingPaymentMethods.tsx';

const card = (id: string, last4: string, isDefault = false): BillingPaymentMethod => ({
  id,
  brand: 'visa',
  last4,
  expMonth: 12,
  expYear: 2030,
  isDefault,
});

/** The cards on file, as clinozy-be keeps them between two reads. */
let onFile: BillingPaymentMethod[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  useOrganizationStore.setState({ organizationId: `org_${'a'.repeat(21)}` });
  onFile = [card('pm_1', '4242', true), card('pm_2', '1881')];
  api.listBillingPaymentMethods.mockImplementation(async () => onFile);
  api.makeDefaultPaymentMethod.mockImplementation(async (id: string) => {
    onFile = onFile.map((method) => ({ ...method, isDefault: method.id === id }));
  });
  api.removePaymentMethod.mockImplementation(async (id: string) => {
    onFile = onFile.filter((method) => method.id !== id);
  });
  api.createPaymentMethodSetup.mockResolvedValue({ clientSecret: 'seti_1' });
});

describe('BillingPaymentMethods — changing the cards', () => {
  it('makes another card the default, and only the default keeps its place', async () => {
    renderWithProviders(<BillingPaymentMethods canManage />);
    await userEvent.setup().click(await screen.findByTestId('billing-make-default-pm_2'));

    expect(api.makeDefaultPaymentMethod).toHaveBeenCalledWith('pm_2');
    expect(await screen.findByTestId('billing-make-default-pm_1')).toBeInTheDocument();
    expect(screen.queryByTestId('billing-remove-card-pm_2')).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(
      'Your plan is now charged to VISA ···· 1881',
    );
  });

  it('removes a card after a confirm', async () => {
    const user = userEvent.setup();
    renderWithProviders(<BillingPaymentMethods canManage />);
    await user.click(await screen.findByTestId('billing-remove-card-pm_2'));
    expect(api.removePaymentMethod).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('billing-remove-card-confirm'));

    await waitFor(() =>
      expect(screen.queryByTestId('billing-payment-method-pm_2')).not.toBeInTheDocument(),
    );
    expect(toast.success).toHaveBeenCalledWith('VISA ···· 1881 removed');
  });

  it('keeps the confirm open and says why when the card is still in use', async () => {
    api.removePaymentMethod.mockRejectedValue(
      new HttpError('Conflict', 409, '/x', 'DELETE', {
        error: { type: 'request_error', code: 'conflict', reason: 'default_card_in_use' },
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<BillingPaymentMethods canManage />);
    await user.click(await screen.findByTestId('billing-remove-card-pm_2'));
    await user.click(screen.getByTestId('billing-remove-card-confirm'));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0]?.[0]).toContain('Your plan is charged to this card');
    expect(screen.getByTestId('billing-remove-card-dialog')).toBeInTheDocument();
  });

  it.each([
    ['takes the place when no card is the default', [], 1],
    ['leaves the default as it is', [card('pm_1', '4242', true)], 0],
  ])('an added card %s', async (_label, before, calls) => {
    onFile = before;
    const user = userEvent.setup();
    renderWithProviders(<BillingPaymentMethods canManage />);
    await user.click(await screen.findByTestId('billing-add-payment-method'));
    onFile = [...before, card('pm_new', '5555')];
    await user.click(await screen.findByTestId('stripe-save'));

    expect(
      await screen.findByTestId('billing-payment-method-pm_new'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(api.makeDefaultPaymentMethod).toHaveBeenCalledTimes(calls),
    );
  });

  it.each([
    ['takes the only card', [card('pm_1', '4242')], 1],
    [
      'leaves the choice between several',
      [card('pm_1', '4242'), card('pm_2', '1881')],
      0,
    ],
  ])('back from Stripe’s page with no default, it %s', async (_label, cards, calls) => {
    onFile = cards;
    window.history.replaceState(
      {},
      '',
      '/?setup_intent_client_secret=seti_1&redirect_status=succeeded',
    );
    renderWithProviders(<BillingPaymentMethods canManage />);
    await screen.findByTestId('billing-payment-method-pm_1');
    await waitFor(() =>
      expect(api.makeDefaultPaymentMethod).toHaveBeenCalledTimes(calls),
    );
    window.history.replaceState({}, '', '/');
  });

  it('shows a member the cards without the buttons', async () => {
    renderWithProviders(<BillingPaymentMethods />);
    await screen.findByTestId('billing-payment-method-pm_2');
    expect(screen.queryByTestId('billing-make-default-pm_2')).not.toBeInTheDocument();
    expect(screen.queryByTestId('billing-remove-card-pm_2')).not.toBeInTheDocument();
  });
});
