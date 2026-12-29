import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { discardThrough, expectAsksAndKeeps } from '@/tests/utils/discard-prompt.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { ApiKeyCreateDialog } from './ApiKeyCreateDialog.tsx';

// The permission picker now reads clinozy-be's catalog (`GET /tenancy/permissions`) intersected
// with what the caller holds, instead of a hardcoded client list. Stub the hook so these
// tests stay about the dialog rather than the fetch.
const { useAssignablePermissionsMock } = vi.hoisted(() => ({
  useAssignablePermissionsMock: vi.fn(() => ({
    rows: [
      { code: 'organization:read', name: 'View Organization', category: 'tenancy' },
      { code: 'membership:read', name: 'View Members', category: 'tenancy' },
      { code: 'membership:update', name: 'Update Members', category: 'tenancy' },
      { code: 'membership:create', name: 'Create Members', category: 'tenancy' },
      { code: 'webhook:manage', name: 'Manage Webhooks', category: 'notify' },
    ],
    isPending: false,
    isError: false,
  })),
}));
vi.mock('@/shared/hooks/useAssignablePermissions/index.ts', () => ({
  useAssignablePermissions: useAssignablePermissionsMock,
}));

const { createMutate, createState, copySensitiveText, notifyError, notifySuccess } =
  vi.hoisted(() => ({
    createMutate: vi.fn(),
    // Mutable so a test can put the mutation in flight; the hook is read on
    // every render, so flipping this before `render` is enough.
    createState: { isPending: false },
    copySensitiveText: vi.fn(),
    notifyError: vi.fn(),
    notifySuccess: vi.fn(),
  }));

vi.mock('@/shared/hooks/useApiKeys/index.ts', () => ({
  useCreateApiKey: () => ({
    mutateAsync: createMutate,
    isPending: createState.isPending,
  }),
}));
// The step-up dialog has its own suite; the guard around it is the real one.
vi.mock('@/shared/components/StepUpDialog/StepUpDialog.tsx', () => ({
  StepUpDialog: ({ onVerified }: { onVerified: (factor: 'email') => void }) => (
    <button type="button" data-testid="step-up-stub" onClick={() => onVerified('email')}>
      verify
    </button>
  ),
}));
vi.mock('@/lib/sensitive-clipboard.ts', () => ({ copySensitiveText }));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const notify = actual.notify as Record<string, unknown>;
  return { ...actual, notify: { ...notify, error: notifyError, success: notifySuccess } };
});

/** A created key, as the mutation hands it back. */
const CREATED = {
  id: 'pat_x',
  name: 'Production server',
  prefix: 'core_ab',
  createdAt: '2026-09-21T00:00:00.000Z',
  secret: 'core_ab_SUPERSECRETVALUE',
};

/** Make the next create succeed with {@link CREATED} (or an override). */
function createSucceeds(key: Partial<typeof CREATED> = {}) {
  createMutate.mockResolvedValue({ ...CREATED, ...key });
}

/** Mounts the trigger (the drawer's dirty guard needs the router) and opens the drawer. */
async function open() {
  renderWithProviders(<ApiKeyCreateDialog />);
  const user = userEvent.setup();
  await user.click(await screen.findByTestId('apikey-create-open'));
  await screen.findByTestId('apikey-create-dialog');
  return user;
}

describe('ApiKeyCreateDialog', () => {
  beforeEach(() => {
    // These are module-level mocks: without a reset, an implementation set by
    // one case decides the next one's outcome.
    createMutate.mockReset().mockResolvedValue(CREATED);
    createState.isPending = false;
    copySensitiveText.mockReset().mockResolvedValue(true);
    notifyError.mockReset();
    notifySuccess.mockReset();
  });

  it('confirms it’s you when the server asks for it, then makes the same key', async () => {
    createMutate
      .mockRejectedValueOnce(
        new HttpError('Forbidden', 403, '/x', 'POST', {
          error: { reason: 'recent_step_up_required' },
        }),
      )
      .mockResolvedValueOnce(CREATED);
    const user = await open();
    await user.type(screen.getByTestId('apikey-name'), 'Production server');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));

    const stepUp = await screen.findByTestId('step-up-stub');
    // Not a failure: nothing is said in the form while the check is open.
    expect(screen.queryByTestId('apikey-error')).not.toBeInTheDocument();
    act(() => stepUp.click());

    expect(await screen.findByTestId('apikey-secret')).toHaveTextContent(CREATED.secret);
    expect(createMutate).toHaveBeenCalledTimes(2);
    expect(createMutate.mock.calls[1]).toEqual(createMutate.mock.calls[0]);
  });

  it('is a child drawer stacked on Settings: named, Back returns, the name focused', async () => {
    await open();

    const drawer = screen.getByRole('dialog', { name: 'Create an API key' });
    expect(drawer).toBe(screen.getByTestId('apikey-create-dialog'));
    expect(drawer).toHaveAttribute('data-slot', 'sheet-content');
    // Stacked over Settings, its dismiss reads "Back" — on the id the specs know.
    expect(screen.getByTestId('apikey-cancel')).toHaveTextContent('Back');
    expect(screen.getByTestId('apikey-create')).toHaveTextContent('Create API key');
    // The name takes focus on open, as it did in the dialog.
    await waitFor(() => expect(screen.getByTestId('apikey-name')).toHaveFocus());
    expect(await axeForDialog(drawer)).toHaveNoViolations();
  });

  it('sends the name, chosen scopes and a NUMBER of days', async () => {
    // Regression: the fetcher used to omit `scopes` (required, and the body is
    // `.strict()` server-side) and send `expires_in_days` as a STRING, so every
    // create this dialog could have made would have been rejected 400.
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Production server');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));

    await waitFor(() =>
      expect(createMutate).toHaveBeenCalledWith({
        name: 'Production server',
        scopes: ['organization:read'],
        expiresInDays: 90,
      }),
    );
  });

  it('omits the expiry entirely for a key that never expires', async () => {
    // clinozy-be caps `expires_in_days` at 365, so "never" cannot be expressed as
    // a bigger number — the field has to be absent.
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Forever');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-expiry'));
    await user.click(await screen.findByRole('option', { name: 'Never' }));
    await user.click(screen.getByTestId('apikey-create'));

    await waitFor(() =>
      expect(createMutate).toHaveBeenCalledWith(
        expect.objectContaining({ expiresInDays: null }),
      ),
    );
  });

  // Bug 100: the reason sat under about 85 permissions, below the screen.
  it('without a scope, says why above the list and goes there, on every press', async () => {
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'No scopes');
    await user.click(screen.getByTestId('apikey-create'));

    const problem = await screen.findByTestId('apikey-scopes-error');
    expect(problem).toHaveTextContent('Pick at least one scope');
    const list = screen.getByRole('group', { name: 'Scopes' });
    expect(list).toHaveAccessibleDescription('Pick at least one scope.');
    expect(problem.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const first = screen.getByTestId('apikey-scope-organization:read');
    expect(first).toHaveFocus();

    const reveal = vi.fn();
    problem.scrollIntoView = reveal;
    await user.click(screen.getByTestId('apikey-create'));
    expect(first).toHaveFocus();
    expect(reveal).toHaveBeenCalled();
    expect(createMutate).not.toHaveBeenCalled();
    expect(
      await axeForDialog(screen.getByTestId('apikey-create-dialog')),
    ).toHaveNoViolations();

    await user.click(first);
    expect(screen.queryByTestId('apikey-scopes-error')).not.toBeInTheDocument();
  });

  it('without a name, says why under the name and focuses it, on every press', async () => {
    const user = await open();
    const name = screen.getByTestId('apikey-name');

    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    const refused = async () => {
      await user.click(screen.getByTestId('apikey-create'));
      expect(await screen.findByTestId('apikey-name-error')).toHaveTextContent(
        'Give the key a name',
      );
      expect(name).toHaveFocus();
    };
    await refused();
    await refused();
    expect(name).toHaveAccessibleDescription('Give the key a name.');
    expect(createMutate).not.toHaveBeenCalled();

    await user.type(name, 'W');
    expect(screen.queryByTestId('apikey-name-error')).not.toBeInTheDocument();
  });

  it('takes a name of 255 characters and stops a longer one in the form', async () => {
    const user = await open();
    const name = screen.getByTestId('apikey-name');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(name);
    await user.paste('n'.repeat(256));
    await user.click(screen.getByTestId('apikey-create'));
    expect(await screen.findByTestId('apikey-name-error')).toHaveTextContent(
      'Use 255 characters or fewer.',
    );
    expect(createMutate).not.toHaveBeenCalled();

    await user.type(name, '{Backspace}');
    await user.click(screen.getByTestId('apikey-create'));
    await waitFor(() => expect(createMutate).toHaveBeenCalledTimes(1));
  });

  // Bug 16: the server took 50 scopes at most while the form offered 85.
  it('sends every permission the form offers', async () => {
    const codes = Array.from({ length: 85 }, (_, index) => `resource-${index}:read`);
    const listed = useAssignablePermissionsMock.getMockImplementation();
    useAssignablePermissionsMock.mockImplementation(() => ({
      rows: codes.map((code) => ({ code, name: code, category: 'app' })),
      isPending: false,
      isError: false,
    }));
    try {
      const user = await open();
      await user.type(screen.getByTestId('apikey-name'), 'All');
      for (const code of codes)
        act(() => screen.getByTestId(`apikey-scope-${code}`).click());
      await user.click(screen.getByTestId('apikey-create'));
      await waitFor(() =>
        expect(createMutate).toHaveBeenCalledWith(
          expect.objectContaining({ scopes: codes }),
        ),
      );
    } finally {
      if (listed) useAssignablePermissionsMock.mockImplementation(listed);
    }
  });

  it('reveals the secret once and holds Done until it is acknowledged', async () => {
    // clinozy-be stores only a hash. A secret dismissed by a stray keypress is
    // gone, and the key has to be rotated — so the gate is not decoration.
    createSucceeds();
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Production server');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));

    expect(await screen.findByTestId('apikey-secret')).toHaveTextContent(
      'core_ab_SUPERSECRETVALUE',
    );
    expect(screen.getByTestId('apikey-secret-done')).toBeDisabled();
    // Nothing to go back to: the reveal has no footer, only its own Done.
    expect(screen.getByRole('dialog', { name: 'Copy your API key' })).toBeInTheDocument();
    expect(screen.queryByTestId('apikey-cancel')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('apikey-secret-ack'));
    expect(screen.getByTestId('apikey-secret-done')).toBeEnabled();

    await user.click(screen.getByTestId('apikey-secret-copy'));
    await waitFor(() =>
      expect(copySensitiveText).toHaveBeenCalledWith('core_ab_SUPERSECRETVALUE'),
    );
  });

  it('keeps the dialog open while an unacknowledged secret is on screen', async () => {
    createSucceeds({ id: 'pat_y', name: 'Escape test', secret: 'core_cd_ANOTHERSECRET' });
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Escape test');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));
    await screen.findByTestId('apikey-secret');

    await user.keyboard('{Escape}');
    expect(screen.getByTestId('apikey-secret')).toBeInTheDocument();
    // …nor by the drawer's ×.
    await user.click(screen.getByTestId('apikey-create-dialog-close'));
    expect(screen.getByTestId('apikey-secret')).toBeInTheDocument();
  });

  it('shows the server reason beside the form and stays open', async () => {
    // A create rejected for a reason the form can act on (a duplicate name, a
    // scope the plan does not allow) must not close the dialog and throw the
    // typed values away — the message belongs next to the field, not only in a
    // toast that fades.
    createMutate.mockRejectedValue(new Error('An API key with that name already exists'));
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Duplicate');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));

    expect(await screen.findByTestId('apikey-error')).toBeInTheDocument();
    expect(screen.getByTestId('apikey-create-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('apikey-name')).toHaveValue('Duplicate');
  });

  it('a second click on a scope takes it off again', async () => {
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Toggling');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-scope-membership:read'));
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));

    await waitFor(() =>
      expect(createMutate).toHaveBeenCalledWith(
        expect.objectContaining({ scopes: ['membership:read'] }),
      ),
    );
  });

  it('Cancel closes the dialog and the next open starts empty', async () => {
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Abandoned');
    await user.click(screen.getByTestId('apikey-create'));
    expect(await screen.findByTestId('apikey-scopes-error')).toBeInTheDocument();

    // Something was typed: it asks first (bug 61).
    const cancel = () => user.click(screen.getByTestId('apikey-cancel'));
    await expectAsksAndKeeps(user, cancel);
    expect(screen.getByTestId('apikey-name')).toHaveValue('Abandoned');
    await discardThrough(user, cancel);
    await waitFor(() =>
      expect(screen.queryByTestId('apikey-create-dialog')).not.toBeInTheDocument(),
    );

    await user.click(screen.getByTestId('apikey-create-open'));
    await screen.findByTestId('apikey-create-dialog');
    // Neither the abandoned name nor the error it produced survives.
    expect(screen.getByTestId('apikey-name')).toHaveValue('');
    expect(screen.queryByTestId('apikey-error')).not.toBeInTheDocument();
    expect(createMutate).not.toHaveBeenCalled();
  });

  it('Done closes the dialog once the secret is acknowledged', async () => {
    createSucceeds();
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Production server');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));
    await screen.findByTestId('apikey-secret');

    await user.click(screen.getByTestId('apikey-secret-ack'));
    await user.click(screen.getByTestId('apikey-secret-done'));

    await waitFor(() =>
      expect(screen.queryByTestId('apikey-create-dialog')).not.toBeInTheDocument(),
    );
    // Reopening lands on the form, not on the secret of the key just made.
    await user.click(screen.getByTestId('apikey-create-open'));
    await screen.findByTestId('apikey-create-dialog');
    expect(screen.queryByTestId('apikey-secret')).not.toBeInTheDocument();
  });

  it('says so when the clipboard refuses the secret', async () => {
    // A silent failure here is the worst case: the user believes they have the
    // secret, closes the only screen that shows it, and has to rotate the key.
    createSucceeds();
    copySensitiveText.mockResolvedValue(false);
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Production server');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));
    await screen.findByTestId('apikey-secret');

    await user.click(screen.getByTestId('apikey-secret-copy'));

    await waitFor(() => expect(notifyError).toHaveBeenCalled());
    expect(notifySuccess).not.toHaveBeenCalled();
  });

  it('confirms a copy that worked', async () => {
    createSucceeds();
    const user = await open();

    await user.type(screen.getByTestId('apikey-name'), 'Production server');
    await user.click(screen.getByTestId('apikey-scope-organization:read'));
    await user.click(screen.getByTestId('apikey-create'));
    await screen.findByTestId('apikey-secret');

    await user.click(screen.getByTestId('apikey-secret-copy'));

    await waitFor(() => expect(notifySuccess).toHaveBeenCalled());
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('cannot be dismissed, or cancelled, while the create is in flight', async () => {
    // Esc and the overlay both come through `onOpenChange`. Closing mid-request
    // would lose the secret of a key the server is about to create.
    createState.isPending = true;
    const user = await open();

    expect(screen.getByTestId('apikey-cancel')).toBeDisabled();
    expect(screen.getByTestId('apikey-create')).toHaveTextContent('Creating…');

    await user.keyboard('{Escape}');
    expect(screen.getByTestId('apikey-create-dialog')).toBeInTheDocument();
  });
});
