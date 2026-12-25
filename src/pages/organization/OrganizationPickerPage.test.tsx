import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import { queryClient } from '@/core/http/queryClient.ts';
import { fetchAllPages } from '@/shared/api/fetch-all-pages.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import type { UseSignInClinicResult } from '@/shared/hooks/useSignInClinic/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import type * as MyInvitationsModule from '@/shared/tenancy/my-invitations.ts';
import type { MyInvitation } from '@/shared/tenancy/my-invitations.ts';
import { myOrganizationsQueryKey } from '@/shared/tenancy/my-organization-summaries.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { OrganizationPickerPage } from './OrganizationPickerPage.tsx';

// Only the paginated fetch is stubbed: the list still goes through the same
// fetcher, mapper and cache the guard chain and the switcher use. (Stubbing
// `fetch-client` instead cycles back through the core kernel and leaves the
// real `apiClient` bound.)
vi.mock('@/shared/api/fetch-all-pages.ts', () => ({ fetchAllPages: vi.fn() }));

// The pending invitations (D84): none unless a test sets some.
const invitationsRef = vi.hoisted(() => ({ value: [] as MyInvitation[] }));
vi.mock('@/shared/tenancy/my-invitations.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof MyInvitationsModule>()),
  useMyInvitations: () => ({ data: invitationsRef.value }),
}));

// The clinic that opens at sign-in (feat-choose-default-clinic): nothing to choose unless a test
// says so.
const signInClinic = vi.hoisted(() => ({
  value: { clinics: [], pinnedId: null, canChoose: false, choose: () => undefined } as
    UseSignInClinicResult | undefined,
}));
vi.mock('@/shared/hooks/useSignInClinic/index.ts', () => ({
  useSignInClinic: () => signInClinic.value,
}));

const fetchPagesMock = vi.mocked(fetchAllPages);

const INVITATION: MyInvitation = {
  id: `inv_${'i'.repeat(21)}`,
  organization: {
    id: `org_${'c'.repeat(21)}`,
    name: 'Skin Studio Adajan',
    slug: 'skin-studio',
    logoUrl: null,
  },
  roleNames: ['Doctor'],
  inviterName: 'Nikunj Mavani',
  expiresAt: '2026-10-17T10:00:00.000Z',
};

const ACME_ID = `org_${'a'.repeat(21)}`;
const PERSONAL_ID = `org_${'p'.repeat(21)}`;

function wireRow(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Acme Inc.',
    slug: 'acme',
    type: 'TEAM',
    status: 'ACTIVE',
    logo_url: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('OrganizationPickerPage', () => {
  beforeEach(() => {
    fetchPagesMock.mockReset();
    queryClient.clear();
    invitationsRef.value = [];
    signInClinic.value = {
      clinics: [],
      pinnedId: null,
      canChoose: false,
      choose: () => undefined,
    };
  });

  // Closed alike by clinozy-be, so opening either is no surprise.
  it.each(['SUSPENDED', 'ARCHIVED'])('tags a %s clinic "Suspended"', async (status) => {
    fetchPagesMock.mockResolvedValue([
      wireRow(ACME_ID, { status }),
      wireRow(`org_${'b'.repeat(21)}`, { name: 'Open clinic', slug: 'open' }),
    ]);
    renderWithProviders(<OrganizationPickerPage />);

    expect(
      await screen.findByTestId('organization-picker-suspended-badge-acme'),
    ).toHaveTextContent('Suspended');
    expect(
      screen.queryByTestId('organization-picker-suspended-badge-open'),
    ).not.toBeInTheDocument();
  });

  it('waits out a 429, then loads the list by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fetchPagesMock.mockRejectedValueOnce(
        new HttpError('slow down', 429, '/users/me/organizations', 'GET', {
          error: { retry_after: 2 },
        }),
      );
      fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
      renderWithProviders(<OrganizationPickerPage />);

      expect(await screen.findByTestId('rate-limit-notice')).toBeInTheDocument();
      expect(screen.queryByTestId('organization-picker-error')).not.toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(2100);
      expect(await screen.findByTestId('organization-picker-option-acme')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists the organizations to pick from', async () => {
    fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
    renderWithProviders(<OrganizationPickerPage />);

    expect(await screen.findByTestId('organization-page')).toBeInTheDocument();
    expect(
      await screen.findByTestId('organization-picker-option-acme'),
    ).toBeInTheDocument();
  });

  it('leaves out a personal organization, which has no slug to link to', async () => {
    // The old fetcher turned the null slug into '' and rendered a row linking to
    // `/organization//dashboard`.
    fetchPagesMock.mockResolvedValue([
      wireRow(ACME_ID),
      wireRow(PERSONAL_ID, { name: 'Personal', slug: null, type: 'PERSONAL' }),
    ]);
    renderWithProviders(<OrganizationPickerPage />);

    expect(
      await screen.findByTestId('organization-picker-option-acme'),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId(/^organization-picker-option-/)).toHaveLength(1);
  });

  it('shows an error state with a retry when the fetch fails', async () => {
    fetchPagesMock.mockRejectedValue(new Error('network down'));
    renderWithProviders(<OrganizationPickerPage />);

    expect(await screen.findByTestId('organization-picker-error')).toBeInTheDocument();
    expect(screen.getByTestId('organization-picker-retry')).toBeInTheDocument();
    expect(screen.queryByTestId('organization-picker-empty')).not.toBeInTheDocument();
  });

  it('shows an empty state when the user has no organizations', async () => {
    fetchPagesMock.mockResolvedValue([]);
    renderWithProviders(<OrganizationPickerPage />);

    // The list's one-liner (EmptyState `inline`) where the rows would be.
    const empty = await screen.findByTestId('organization-picker-empty');
    expect(empty).toHaveAttribute('data-variant', 'inline');
    expect(empty.tagName).toBe('P');
  });

  it('sits in the 360px card on the signed-out canvas, under the page heading', async () => {
    fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
    renderWithProviders(<OrganizationPickerPage />);

    const page = await screen.findByTestId('organization-page');
    expect(page).toHaveClass('bg-canvas');
    expect(screen.getByTestId('brand-logo')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Select organization' }),
    ).toBeInTheDocument();
    expect(page.querySelector('[data-slot="public-stage"]')).toHaveClass('max-w-90');
  });

  it('draws each organization as an All sections row — tone tile, name, slug, chevron', async () => {
    fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
    const { container } = renderWithProviders(<OrganizationPickerPage />);

    const row = await screen.findByTestId('organization-picker-option-acme');
    // The link opens the clinic; the row around it carries the shape.
    expect(row.parentElement).toHaveClass('rounded-lg', 'hover:bg-muted');
    expect(row).toHaveTextContent('Acme Inc.acme');
    expect(row.querySelector('.size-7.rounded-md')).not.toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('marks the active organization as the current row (All sections current)', async () => {
    // `isActive` is derived on read from the organization store.
    useOrganizationStore.setState({ organizationId: ACME_ID });
    try {
      fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
      renderWithProviders(<OrganizationPickerPage />);

      const row = await screen.findByTestId('organization-picker-option-acme');
      expect(row).toHaveAttribute('aria-current', 'true');
      expect(row.parentElement).toHaveClass('bg-canvas', 'border-border-strong');
    } finally {
      useOrganizationStore.setState({ organizationId: null });
    }
  });

  /*
   * The guard chain that decided the user belongs here already resolved their
   * organization list, so a warm arrival should render rows on the FIRST paint
   * rather than two skeletons. The picker now reads that same cache entry.
   */
  it('renders rows immediately from the warm organization-list cache', async () => {
    queryClient.setQueryData(myOrganizationsQueryKey, [
      {
        id: ACME_ID,
        name: 'Acme Inc.',
        slug: 'acme',
        type: 'TEAM',
        status: 'ACTIVE',
        logoUrl: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        isActive: true,
      },
    ]);
    // Never resolves: anything on screen came from the cache, not a fetch.
    fetchPagesMock.mockImplementation(() => new Promise(() => {}));

    // The app's own client, which the guard chain filled — as in the app.
    renderWithProviders(<OrganizationPickerPage />, { queryClient });

    expect(
      await screen.findByTestId('organization-picker-option-acme'),
    ).toBeInTheDocument();
  });

  describe('the clinic that opens at sign-in (feat-choose-default-clinic)', () => {
    const DEMO_ID = `org_${'d'.repeat(21)}`;
    const LONG_NAME = 'Breitenberg, Schroeder and Reilly-Nitzsche';

    function choosable(pinnedId: string | null) {
      const choose = vi.fn();
      signInClinic.value = { clinics: [], pinnedId, canChoose: true, choose };
      fetchPagesMock.mockResolvedValue([
        wireRow(ACME_ID),
        wireRow(DEMO_ID, { name: LONG_NAME, slug: 'demo' }),
      ]);
      return choose;
    }

    it('stars a clinic to open it at sign-in, with a hint under the list', async () => {
      const choose = choosable(null);
      const { container } = renderWithProviders(<OrganizationPickerPage />);

      const star = await screen.findByTestId('organization-picker-default-acme');
      expect(star).toHaveAttribute('aria-pressed', 'false');
      expect(star).toHaveAccessibleName('Open Acme Inc. at sign-in');
      expect(screen.getByTestId('organization-picker-default-hint')).toHaveTextContent(
        'Star a clinic to open it every time you sign in.',
      );
      expect(
        screen.queryByTestId(/^organization-picker-default-badge-/),
      ).not.toBeInTheDocument();
      expect(await axe(container)).toHaveNoViolations();

      await userEvent.click(star);
      expect(choose).toHaveBeenCalledWith(ACME_ID);
    });

    it('labels the default clinic and its star goes back to the clinic used last', async () => {
      const choose = choosable(DEMO_ID);
      renderWithProviders(<OrganizationPickerPage />);

      const star = await screen.findByTestId('organization-picker-default-demo');
      expect(star).toHaveAttribute('aria-pressed', 'true');
      expect(star).toHaveAccessibleName(`Stop opening ${LONG_NAME} at sign-in`);
      // "Default" is part of the link, so it is read with the clinic's name.
      expect(screen.getByTestId('organization-picker-option-demo')).toHaveTextContent(
        `${LONG_NAME}demoDefault`,
      );
      expect(screen.getByTestId('organization-picker-default-acme')).toHaveAttribute(
        'aria-pressed',
        'false',
      );

      await userEvent.click(star);
      expect(choose).toHaveBeenCalledWith(null);
    });

    it('lets a long name wrap instead of cutting it', async () => {
      choosable(null);
      renderWithProviders(<OrganizationPickerPage />);

      const name = await screen.findByText(LONG_NAME);
      expect(name).toHaveClass('break-words');
      expect(name).not.toHaveClass('truncate');
    });

    it('offers no star when there is nothing to choose between', async () => {
      fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
      renderWithProviders(<OrganizationPickerPage />);

      expect(
        await screen.findByTestId('organization-picker-option-acme'),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId('organization-picker-default-acme'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('organization-picker-default-hint'),
      ).not.toBeInTheDocument();
    });
  });

  describe('pending invitations (D84)', () => {
    it('reads "You’re invited" for someone in no organization, with their invitation and a way out', async () => {
      invitationsRef.value = [INVITATION];
      fetchPagesMock.mockResolvedValue([]);
      const { container } = renderWithProviders(<OrganizationPickerPage />);

      expect(
        await screen.findByRole('heading', { level: 1, name: 'You’re invited' }),
      ).toBeInTheDocument();
      const row = screen.getByTestId(`organization-picker-invitation-${INVITATION.id}`);
      expect(row).toHaveTextContent('Skin Studio Adajan');
      expect(row).toHaveTextContent('Doctor · Invited by Nikunj Mavani');
      // Not "you're not part of any organization yet" — they are invited into one.
      expect(screen.queryByTestId('organization-picker-empty')).not.toBeInTheDocument();
      expect(screen.getByTestId('organization-picker-create')).toHaveTextContent(
        'Create my own organization instead',
      );
      expect(await axe(container)).toHaveNoViolations();
    });

    it('keeps "Select organization" for a member of one, the invitations above the list', async () => {
      invitationsRef.value = [INVITATION];
      fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
      renderWithProviders(<OrganizationPickerPage />);

      expect(
        await screen.findByTestId('organization-picker-option-acme'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 1, name: 'Select organization' }),
      ).toBeInTheDocument();
      expect(screen.getByTestId('organization-picker-invitations')).toBeInTheDocument();
      expect(screen.getByTestId('organization-picker-create')).toHaveTextContent(
        'Create organization',
      );
    });

    it('shows no invitations section without invitations', async () => {
      fetchPagesMock.mockResolvedValue([wireRow(ACME_ID)]);
      renderWithProviders(<OrganizationPickerPage />);

      expect(
        await screen.findByTestId('organization-picker-option-acme'),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId('organization-picker-invitations'),
      ).not.toBeInTheDocument();
    });
  });
});
