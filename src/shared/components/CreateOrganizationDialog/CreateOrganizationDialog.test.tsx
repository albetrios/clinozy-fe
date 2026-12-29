import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useWorkspaceSwitchStore } from '@/shared/store/useWorkspaceSwitchStore/index.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { discardThrough, expectAsksAndKeeps } from '@/tests/utils/discard-prompt.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { CreateOrganizationDialog } from './CreateOrganizationDialog.tsx';

const navigateMock = vi.fn();

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useNavigate: () => navigateMock };
});

const switchToOrganization = vi.fn();
vi.mock('@/shared/tenancy/switch.ts', () => ({
  switchToOrganization: (...args: unknown[]) => switchToOrganization(...args),
}));

const hydrateSessionContext = vi.fn();
vi.mock('@/shared/tenancy/session-context.ts', () => ({
  hydrateSessionContext: (...args: unknown[]) => hydrateSessionContext(...args),
}));

const createOrganization = vi.fn();
vi.mock('@/shared/tenancy/my-organizations.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createOrganization: (...args: unknown[]) => createOrganization(...args),
  };
});

/** An errors-namespace line as the bundle renders it — never the English literal. */
const errorsCopy = (key: string) => i18n.t(key, { ns: ERRORS_NS, lng: 'en' });

const notifyError = vi.fn();
const notifySuccess = vi.fn();
const notifyWarning = vi.fn();
vi.mock('@/shared/notify/index.ts', () => ({
  notify: {
    error: (...args: unknown[]) => notifyError(...args),
    success: (...args: unknown[]) => notifySuccess(...args),
    warning: (...args: unknown[]) => notifyWarning(...args),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));

describe('CreateOrganizationDialog', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useWorkspaceSwitchStore.getState().endSwitch();
    navigateMock.mockResolvedValue(undefined);
    switchToOrganization.mockResolvedValue(undefined);
    hydrateSessionContext.mockResolvedValue({ organizations: [] });
    createOrganization.mockResolvedValue({
      id: 'org_new',
      name: 'New Org',
      slug: 'new-org',
    });
  });

  it('is a drawer: named, Cancel and Create in its footer, the name focused', async () => {
    const onOpenChange = vi.fn();
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={onOpenChange} />);

    const drawer = await screen.findByTestId('create-organization-dialog');
    expect(screen.getByRole('dialog', { name: 'Create organization' })).toBe(drawer);
    const submit = screen.getByTestId('create-organization-dialog-submit');
    expect(submit).toHaveTextContent('Create organization');
    // It submits the form, so Enter in either field creates too.
    expect(submit).toHaveAttribute('type', 'submit');
    expect(submit).toHaveAttribute(
      'form',
      screen.getByTestId('create-organization-dialog-form').id,
    );
    await vi.waitFor(() =>
      expect(screen.getByTestId('create-organization-dialog-name')).toHaveFocus(),
    );
    expect(await axeForDialog(drawer)).toHaveNoViolations();

    // Its own "Cancel" (layout copy — it also opens over the picker, outside the shell).
    const cancel = screen.getByTestId('create-organization-dialog-dismiss');
    expect(cancel).toHaveTextContent('Cancel');
    cancel.click();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('asks before a typed name is lost, and starts empty the next time (bug 61)', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={onOpenChange} />);
    const name = await screen.findByTestId('create-organization-dialog-name');
    await user.type(name, 'Glow Clinic');
    const cancel = () =>
      user.click(screen.getByTestId('create-organization-dialog-dismiss'));
    await expectAsksAndKeeps(user, cancel);
    expect(name).toHaveValue('Glow Clinic');
    expect(onOpenChange).not.toHaveBeenCalled();
    await discardThrough(user, cancel);
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(name).toHaveValue('');
  });

  it('holds every exit and reads "Creating…" while the create runs', async () => {
    createOrganization.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={onOpenChange} />);

    await user.type(
      await screen.findByTestId('create-organization-dialog-name'),
      'New Org',
    );
    await user.click(screen.getByTestId('create-organization-dialog-submit'));

    await vi.waitFor(() =>
      expect(screen.getByTestId('create-organization-dialog-submit')).toHaveTextContent(
        'Creating…',
      ),
    );
    expect(screen.getByTestId('create-organization-dialog-dismiss')).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('creates the organization and navigates to its home', async () => {
    const user = userEvent.setup();
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

    await user.type(
      await screen.findByTestId('create-organization-dialog-name'),
      'New Org',
    );
    await user.click(screen.getByTestId('create-organization-dialog-submit'));

    await vi.waitFor(() => {
      expect(switchToOrganization).toHaveBeenCalledWith('org_new');
      expect(navigateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          to: '/organization/$organizationSlug',
          params: { organizationSlug: 'new-org' },
        }),
      );
    });
    // A push, not a replace: created from inside an organization, a replace
    // overwrote that organization's history entry, so Back from the new one
    // skipped past the organization the user had been in.
    expect(navigateMock.mock.calls.at(-1)?.[0]).not.toHaveProperty('replace', true);
  });

  /**
   * QA-7: an invalid Workspace URL stopped the submit and said nothing. The
   * dialog stayed open, the page did not move, and there was not one
   * `role="alert"` anywhere on the form — so pressing Create looked like a
   * dead button. The name field beside it had always explained itself.
   */
  describe('an invalid Workspace URL says so', () => {
    it('explains the refusal instead of failing silently', async () => {
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

      await user.type(
        await screen.findByTestId('create-organization-dialog-name'),
        'QA Org',
      );
      // What a user types under a label reading "Workspace URL" when they have
      // the organization's name in their head.
      await user.type(
        screen.getByTestId('create-organization-dialog-slug'),
        'QA Org 4877!',
      );
      await user.click(screen.getByTestId('create-organization-dialog-submit'));

      const error = await screen.findByTestId('create-organization-dialog-slug-error');
      expect(error).toHaveTextContent(
        errorsCopy(ERRORS_KEYS.frontend.organization.slugFormat),
      );
      expect(error).toHaveAttribute('role', 'alert');
      expect(screen.getByTestId('create-organization-dialog-slug')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      // Nothing was created — the refusal itself was always right.
      expect(createOrganization).not.toHaveBeenCalled();
    });

    it('names the length when length is what is wrong', async () => {
      // The charset and length rules used to be one regex, so a 60-character
      // all-lowercase slug was told to use lowercase letters. Harmless while
      // the message was invisible; misdirection once it is on screen.
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

      await user.type(
        await screen.findByTestId('create-organization-dialog-name'),
        'QA Org',
      );
      await user.type(
        screen.getByTestId('create-organization-dialog-slug'),
        'a'.repeat(51),
      );
      await user.click(screen.getByTestId('create-organization-dialog-submit'));

      expect(
        await screen.findByTestId('create-organization-dialog-slug-error'),
      ).toHaveTextContent(errorsCopy(ERRORS_KEYS.frontend.organization.slugTooLong));
      expect(createOrganization).not.toHaveBeenCalled();
    });

    it('clears the message once the URL is valid, and creates', async () => {
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

      await user.type(
        await screen.findByTestId('create-organization-dialog-name'),
        'QA Org',
      );
      const slug = screen.getByTestId('create-organization-dialog-slug');
      await user.type(slug, 'QA Org');
      await user.click(screen.getByTestId('create-organization-dialog-submit'));
      await screen.findByTestId('create-organization-dialog-slug-error');

      await user.clear(slug);
      await user.type(slug, 'qa-org');
      await user.click(screen.getByTestId('create-organization-dialog-submit'));

      await vi.waitFor(() =>
        expect(createOrganization).toHaveBeenCalledWith({
          name: 'QA Org',
          slug: 'qa-org',
        }),
      );
      expect(
        screen.queryByTestId('create-organization-dialog-slug-error'),
      ).not.toBeInTheDocument();
    });

    /**
     * The form allowed a dash at either end and two in a row, which clinozy-be's
     * `SLUG_REGEX` refuses — the person then got only a vague "Invalid values" toast.
     */
    it.each(['-shop-', 'shop-', '-shop', 'a--b'])(
      'refuses %s under the URL field before sending',
      async (typed) => {
        const user = userEvent.setup();
        renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

        await user.type(
          await screen.findByTestId('create-organization-dialog-name'),
          'Shop',
        );
        await user.type(screen.getByTestId('create-organization-dialog-slug'), typed);
        await user.click(screen.getByTestId('create-organization-dialog-submit'));

        expect(
          await screen.findByTestId('create-organization-dialog-slug-error'),
        ).toHaveTextContent('Use letters and numbers, with single dashes between them.');
        expect(createOrganization).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['my-shop', 'my-shop'],
      ['shop2', 'shop2'],
      // The server takes only lower case: typed capitals are lowered, not refused.
      ['My-Shop', 'my-shop'],
    ])('sends %s as %s', async (typed, sent) => {
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

      await user.type(
        await screen.findByTestId('create-organization-dialog-name'),
        'Shop',
      );
      await user.type(screen.getByTestId('create-organization-dialog-slug'), typed);
      await user.click(screen.getByTestId('create-organization-dialog-submit'));

      await vi.waitFor(() =>
        expect(createOrganization).toHaveBeenCalledWith({ name: 'Shop', slug: sent }),
      );
      expect(
        screen.queryByTestId('create-organization-dialog-slug-error'),
      ).not.toBeInTheDocument();
    });

    it('still treats an empty Workspace URL as "pick one for me"', async () => {
      // The field is optional; making its failure visible must not make blank
      // a failure.
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

      await user.type(
        await screen.findByTestId('create-organization-dialog-name'),
        'QA Org',
      );
      await user.click(screen.getByTestId('create-organization-dialog-submit'));

      await vi.waitFor(() =>
        expect(createOrganization).toHaveBeenCalledWith({
          name: 'QA Org',
          slug: undefined,
        }),
      );
      expect(
        screen.queryByTestId('create-organization-dialog-slug-error'),
      ).not.toBeInTheDocument();
    });
  });

  // ── the server's refusal of a field shows under that field ──────────

  describe("the server's refusal of a field shows under it", () => {
    const submitShop = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(
        await screen.findByTestId('create-organization-dialog-name'),
        'Shop',
      );
      await user.type(screen.getByTestId('create-organization-dialog-slug'), 'shop');
      await user.click(screen.getByTestId('create-organization-dialog-submit'));
    };

    it('puts a 400 naming body.slug under the URL field, focused, with no toast', async () => {
      createOrganization.mockRejectedValueOnce(
        new HttpError('Bad Request', 400, '/tenancy/organizations', 'POST', {
          error: {
            type: 'validation_error',
            detail: 'Invalid values for fields in request',
            errors: [
              {
                field: 'body.slug',
                message: 'Slug must be lowercase alphanumeric and hyphens only',
              },
            ],
          },
        }),
      );
      const user = userEvent.setup();
      const onOpenChange = vi.fn();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={onOpenChange} />);
      await submitShop(user);

      expect(
        await screen.findByTestId('create-organization-dialog-slug-error'),
      ).toHaveTextContent('Slug must be lowercase alphanumeric and hyphens only');
      expect(screen.getByTestId('create-organization-dialog-slug')).toHaveFocus();
      expect(notifyError).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
    });

    it('puts a taken URL (409 organization_slug_exists) under the URL field', async () => {
      createOrganization.mockRejectedValueOnce(
        new HttpError('Conflict', 409, '/tenancy/organizations', 'POST', {
          error: {
            reason: 'organization_slug_exists',
            detail: 'Organization with slug "shop" already exists',
          },
        }),
      );
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);
      await submitShop(user);

      expect(
        await screen.findByTestId('create-organization-dialog-slug-error'),
      ).toHaveTextContent(errorsCopy(ERRORS_KEYS.api.reasons.organizationSlugExists));
      expect(screen.getByTestId('create-organization-dialog-slug')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(notifyError).not.toHaveBeenCalled();
    });

    it('keeps the toast for a taken URL when no URL was typed — the server made it', async () => {
      // With the field empty the URL is made from the name: nothing in the empty field can fix
      // a 409 about it.
      createOrganization.mockRejectedValueOnce(
        new HttpError('Conflict', 409, '/tenancy/organizations', 'POST', {
          error: { reason: 'organization_slug_exists', detail: 'No free slug' },
        }),
      );
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);
      await user.type(
        await screen.findByTestId('create-organization-dialog-name'),
        'Shop',
      );
      await user.click(screen.getByTestId('create-organization-dialog-submit'));

      await vi.waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
      expect(createOrganization).toHaveBeenCalledWith({ name: 'Shop', slug: undefined });
      expect(
        screen.queryByTestId('create-organization-dialog-slug-error'),
      ).not.toBeInTheDocument();
    });

    it("says an empty name is required, in the reader's words", async () => {
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);
      await screen.findByTestId('create-organization-dialog-name');
      await user.click(screen.getByTestId('create-organization-dialog-submit'));

      expect(
        await screen.findByTestId('create-organization-dialog-name-error'),
      ).toHaveTextContent(errorsCopy(ERRORS_KEYS.frontend.organization.nameRequired));
      expect(createOrganization).not.toHaveBeenCalled();
    });

    it('keeps the toast for a refusal that names no field of the form', async () => {
      createOrganization.mockRejectedValueOnce(
        new HttpError('Bad Request', 400, '/tenancy/organizations', 'POST', {
          error: {
            type: 'validation_error',
            errors: [{ field: 'body.logo_color', message: 'Invalid colour' }],
          },
        }),
      );
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);
      await submitShop(user);

      await vi.waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
      expect(
        screen.queryByTestId('create-organization-dialog-slug-error'),
      ).not.toBeInTheDocument();
    });

    it('keeps the toast for a server failure', async () => {
      createOrganization.mockRejectedValueOnce(
        new HttpError('Server Error', 500, '/tenancy/organizations', 'POST', {}),
      );
      const user = userEvent.setup();
      renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);
      await submitShop(user);

      await vi.waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
      expect(
        screen.queryByTestId('create-organization-dialog-slug-error'),
      ).not.toBeInTheDocument();
    });
  });

  // ── SET-6: only the create is a form-level failure ────────────────────────

  it('keeps the user on the form and shows the real error when the create fails', async () => {
    // A create failure IS the user's problem to fix — surface what actually
    // went wrong rather than a generic "check the form".
    const user = userEvent.setup();
    createOrganization.mockRejectedValueOnce(new Error('Slug already taken'));
    const onOpenChange = vi.fn();
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={onOpenChange} />);

    await user.type(
      await screen.findByTestId('create-organization-dialog-name'),
      'New Org',
    );
    await user.click(screen.getByTestId('create-organization-dialog-submit'));

    await vi.waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    // Still open, so the user can correct it — and nothing was provisioned.
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(switchToOrganization).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('does not send the user back to the form when a POST-create step fails', async () => {
    // Regression: one catch wrapped create + hydrate + switch + invalidate +
    // navigate, so a failure AFTER the org existed showed a form-validation
    // error and kept the dialog open. The user "fixed" the form, resubmitted,
    // and created a duplicate organization.
    const user = userEvent.setup();
    switchToOrganization.mockRejectedValueOnce(new Error('switch failed'));
    const onOpenChange = vi.fn();
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={onOpenChange} />);

    await user.type(
      await screen.findByTestId('create-organization-dialog-name'),
      'New Org',
    );
    await user.click(screen.getByTestId('create-organization-dialog-submit'));

    await vi.waitFor(() => expect(notifyWarning).toHaveBeenCalledTimes(1));
    // The org exists, so it is reported as created…
    expect(notifySuccess).toHaveBeenCalledTimes(1);
    // …the dialog closes so it cannot be resubmitted…
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // …and the failure is NOT dressed up as a form error.
    expect(notifyError).not.toHaveBeenCalled();
    expect(createOrganization).toHaveBeenCalledTimes(1);
  });

  // Regression (QA-V3-2): the dialog closes before a four-await hop (context
  // re-read, token re-mint, cache invalidation, navigation), so the screen
  // underneath stayed on the OLD workspace — still ticked in the switcher — and
  // the create looked like it had failed and then auto-switched by itself.
  it('covers the post-create hop with the workspace-switch overlay', async () => {
    const user = userEvent.setup();
    let switchingDuringHop: string | null = null;
    switchToOrganization.mockImplementation(() => {
      switchingDuringHop = useWorkspaceSwitchStore.getState().switchingTo;
      return Promise.resolve(undefined);
    });
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

    await user.type(
      await screen.findByTestId('create-organization-dialog-name'),
      'New Org',
    );
    await user.click(screen.getByTestId('create-organization-dialog-submit'));

    await vi.waitFor(() => expect(navigateMock).toHaveBeenCalled());
    expect(switchingDuringHop).toBe('New Org');
    // …and released once the hop lands, whatever the outcome.
    await vi.waitFor(() =>
      expect(useWorkspaceSwitchStore.getState().switchingTo).toBeNull(),
    );
  });

  it('releases the overlay when the post-create hop fails', async () => {
    const user = userEvent.setup();
    switchToOrganization.mockRejectedValueOnce(new Error('switch failed'));
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);

    await user.type(
      await screen.findByTestId('create-organization-dialog-name'),
      'New Org',
    );
    await user.click(screen.getByTestId('create-organization-dialog-submit'));

    await vi.waitFor(() => expect(notifyWarning).toHaveBeenCalledTimes(1));
    expect(useWorkspaceSwitchStore.getState().switchingTo).toBeNull();
  });

  it('drops a double-click on Create — one organization', async () => {
    // The submit CREATES an organization. `isSubmitting` only disables the
    // button after React re-renders, so both clicks must be dispatched inside
    // one act batch to reproduce the live frame.
    renderWithProviders(<CreateOrganizationDialog open onOpenChange={() => {}} />);
    const user = userEvent.setup();
    await user.type(
      await screen.findByTestId('create-organization-dialog-name'),
      'New Org',
    );
    const submit = screen.getByTestId('create-organization-dialog-submit');

    await act(async () => {
      submit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      submit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await vi.waitFor(() => expect(navigateMock).toHaveBeenCalled());
    expect(createOrganization).toHaveBeenCalledTimes(1);
    expect(switchToOrganization).toHaveBeenCalledTimes(1);
  });
});
