import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { expectAsksAndKeeps } from '@/tests/utils/discard-prompt.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { WebhookFormDialog, type WebhookFormDialogProps } from './WebhookFormDialog.tsx';

const { createMutate, updateMutate, useWebhookEventsMock } = vi.hoisted(() => ({
  createMutate: vi.fn(),
  updateMutate: vi.fn(),
  useWebhookEventsMock: vi.fn(),
}));
vi.mock('@/shared/hooks/useWebhooks/index.ts', () => ({
  useCreateWebhook: () => ({ isPending: false, mutate: createMutate }),
  useUpdateWebhook: () => ({ isPending: false, mutate: updateMutate }),
}));
vi.mock('@/shared/hooks/useWebhookEvents/index.ts', () => ({
  useWebhookEvents: useWebhookEventsMock,
}));

const WEBHOOK = {
  id: 'whk_1',
  url: 'https://x.test/hook',
  events: ['membership.created'],
  active: true,
  createdAt: '2026-06-01T00:00:00.000Z',
};

function catalog(overrides: Record<string, unknown> = {}) {
  return {
    rows: [
      { event: 'membership.created', description: 'When a membership is created' },
      { event: 'subscription.updated', description: 'When a subscription is updated' },
    ],
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  useWebhookEventsMock.mockReturnValue(catalog());
});

/** Opens the drawer (its dirty guard needs the router) and waits for it to mount. */
async function renderForm(webhook: WebhookFormDialogProps['webhook']) {
  renderWithProviders(
    <WebhookFormDialog open onOpenChange={vi.fn()} webhook={webhook} />,
  );
  return screen.findByTestId('webhook-form-dialog');
}

describe('WebhookFormDialog — create', () => {
  it('is a child drawer stacked on Settings: named, Back returns, the URL focused', async () => {
    const drawer = await renderForm(null);

    expect(screen.getByRole('dialog', { name: 'Add a webhook' })).toBe(drawer);
    expect(screen.getByTestId('webhook-cancel')).toHaveTextContent('Back');
    expect(screen.getByTestId('webhook-save')).toHaveTextContent('Create webhook');
    await vi.waitFor(() => expect(screen.getByTestId('webhook-url')).toHaveFocus());
    expect(await axeForDialog(drawer)).toHaveNoViolations();
  });

  it('says under the URL that another webhook already has it, until the URL changes', async () => {
    createMutate.mockImplementation((_input, handlers) => {
      handlers.onError(
        new HttpError('Conflict', 409, '/x', 'POST', {
          error: { reason: 'webhook_url_in_use' },
        }),
      );
    });
    const user = userEvent.setup();
    await renderForm(null);
    const url = screen.getByTestId('webhook-url');
    await user.type(url, 'https://x.test/hook');
    await user.click(screen.getByTestId('webhook-event-membership.created'));
    await user.click(screen.getByTestId('webhook-save'));

    expect(screen.getByTestId('webhook-url-error')).toHaveTextContent(
      /already uses this/,
    );
    expect(url).toHaveAttribute('aria-invalid', 'true');
    expect(url).toHaveAccessibleDescription(/already uses this/);
    expect(screen.queryByTestId('webhook-error')).not.toBeInTheDocument();

    await user.type(url, 's');
    expect(screen.queryByTestId('webhook-url-error')).not.toBeInTheDocument();
    expect(url).not.toHaveAttribute('aria-invalid');
  });

  it('asks before a changed webhook is lost; events put back are no change (bug 61)', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderWithProviders(
      <WebhookFormDialog open onOpenChange={onOpenChange} webhook={WEBHOOK} />,
    );
    const event = await screen.findByTestId('webhook-event-subscription.updated');
    const back = () => user.click(screen.getByTestId('webhook-cancel'));
    await user.click(event);
    await expectAsksAndKeeps(user, back);
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(event);
    await back();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
  });

  it('offers the catalog from the API, not a hardcoded list', async () => {
    await renderForm(null);
    expect(screen.getByTestId('webhook-event-membership.created')).toBeInTheDocument();
    expect(screen.getByTestId('webhook-event-subscription.updated')).toBeInTheDocument();
    // The name the old client-side list offered and clinozy-be never dispatches.
    expect(screen.queryByTestId('webhook-event-member.created')).not.toBeInTheDocument();
  });

  it('submits the chosen url and events', async () => {
    const user = userEvent.setup();
    await renderForm(null);

    await user.type(screen.getByTestId('webhook-url'), 'https://new.test/hook');
    await user.click(screen.getByTestId('webhook-event-membership.created'));
    await user.click(screen.getByTestId('webhook-save'));

    expect(createMutate).toHaveBeenCalledWith(
      { url: 'https://new.test/hook', events: ['membership.created'] },
      expect.anything(),
    );
  });

  // clinozy-be's `httpsUrl` rejects any other scheme. Catching it here turns a round-trip 400
  // into a message on the field.
  it('refuses a non-HTTPS URL before it reaches the API', async () => {
    const user = userEvent.setup();
    await renderForm(null);

    await user.type(screen.getByTestId('webhook-url'), 'http://insecure.test/hook');
    await user.click(screen.getByTestId('webhook-event-membership.created'));
    await user.click(screen.getByTestId('webhook-save'));

    expect(createMutate).not.toHaveBeenCalled();
    const url = screen.getByTestId('webhook-url');
    expect(url).toHaveAccessibleDescription(
      'Enter a full web address that starts with https://.',
    );
    expect(url).toHaveFocus();
  });

  it('requires at least one event', async () => {
    const user = userEvent.setup();
    await renderForm(null);

    await user.type(screen.getByTestId('webhook-url'), 'https://new.test/hook');
    await user.click(screen.getByTestId('webhook-save'));

    expect(createMutate).not.toHaveBeenCalled();
    // Above the events and in view (bug 100), and again on the next press.
    const problem = screen.getByTestId('webhook-events-required');
    expect(problem).toHaveTextContent('Choose at least one event.');
    expect(screen.getByRole('group', { name: 'Events' })).toHaveAccessibleDescription(
      'Choose at least one event.',
    );
    const event = screen.getByTestId('webhook-event-membership.created');
    expect(event).toHaveFocus();
    screen.getByTestId('webhook-url').focus();
    await user.click(screen.getByTestId('webhook-save'));
    expect(event).toHaveFocus();

    await user.click(event);
    expect(screen.queryByTestId('webhook-events-required')).not.toBeInTheDocument();
  });

  it('says a URL is too long under it', async () => {
    const user = userEvent.setup();
    await renderForm(null);
    await user.click(screen.getByTestId('webhook-url'));
    await user.paste(`https://new.test/${'a'.repeat(2048)}`);
    await user.click(screen.getByTestId('webhook-save'));
    expect(screen.getByTestId('webhook-url-error')).toHaveTextContent('too long');
  });
});

describe('WebhookFormDialog — edit', () => {
  it('prefills from the webhook being edited', async () => {
    await renderForm(WEBHOOK);
    expect(screen.getByTestId('webhook-url')).toHaveValue('https://x.test/hook');
    expect(screen.getByTestId('webhook-event-membership.created')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('webhook-event-subscription.updated')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('updates through the id it was given', async () => {
    const user = userEvent.setup();
    await renderForm(WEBHOOK);

    await user.click(screen.getByTestId('webhook-event-subscription.updated'));
    await user.click(screen.getByTestId('webhook-save'));

    expect(updateMutate).toHaveBeenCalledWith(
      {
        id: 'whk_1',
        input: {
          url: 'https://x.test/hook',
          events: ['membership.created', 'subscription.updated'],
        },
      },
      expect.anything(),
    );
    expect(createMutate).not.toHaveBeenCalled();
  });
});

describe('WebhookFormDialog — catalog states', () => {
  it('shows a skeleton while the catalog loads', async () => {
    useWebhookEventsMock.mockReturnValue(catalog({ isPending: true, rows: [] }));
    await renderForm(null);
    expect(screen.getByTestId('webhook-events-loading')).toBeInTheDocument();
  });

  // A failed catalog must never read as "no events exist" — that invites saving a webhook
  // subscribed to nothing, which is exactly the silent-no-op this work removes.
  it('offers a retry when the catalog fails, rather than an empty checklist', async () => {
    useWebhookEventsMock.mockReturnValue(catalog({ isError: true, rows: [] }));
    await renderForm(null);
    expect(screen.getByTestId('webhook-events-error')).toBeInTheDocument();
    expect(screen.queryByTestId('webhook-events-empty')).not.toBeInTheDocument();
  });

  it('says so plainly when the catalog is genuinely empty', async () => {
    useWebhookEventsMock.mockReturnValue(catalog({ rows: [] }));
    await renderForm(null);
    expect(screen.getByTestId('webhook-events-empty')).toBeInTheDocument();
  });
});
