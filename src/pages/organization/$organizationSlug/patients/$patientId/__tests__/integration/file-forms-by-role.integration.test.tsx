import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Role } from '@/shared/api/app/app-schema.ts';
import type * as FeedbackApi from '@/shared/api/app/feedback-api.ts';
import { createReview } from '@/shared/api/app/feedback-api.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import { viewablePatientFileSections } from '@/shared/app/patient-file-sections.ts';
import { PRESET_CODES, previewPreset } from '@/tests/utils/app-preset-codes.ts';
import { DOCTOR_NISHA } from '@/tests/utils/appointment-doubles.ts';
import { patientFile, TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';

import {
  patientFileUrl,
  renderPatientFile,
  resetPatientFile,
} from './patient-file-test-router.tsx';

/*
 * A form over the whole file — Edit patient, a check-in, a review — opens for whoever may use it,
 * over a page they may see (bug 68), each role holding its preset's codes.
 */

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
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notify: notifyMock,
}));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientFile: vi.fn(),
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchTeamDirectory: vi.fn(async () => [DOCTOR_NISHA]),
}));
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => DOCTOR_NISHA.id),
}));
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/feedback-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof FeedbackApi>()),
  fetchPreviousCheckIn: vi.fn(async () => null),
  listPatientFeedback: vi.fn(async () => []),
  createReview: vi.fn(),
}));

const at = (rest: string) => patientFileUrl(TEST_PATIENT_ID, rest);

/** The sections a role may open, by its codes. */
const sectionsOf = (role: Role) =>
  viewablePatientFileSections({
    patients: PRESET_CODES[role].includes('patient:read'),
    billing: PRESET_CODES[role].includes('payment:read'),
    canCode: (code) => (PRESET_CODES[role] as readonly string[]).includes(code),
  });

/** Nothing on its way any more: a guard that would send the form away has had its turn. */
async function settled(queryClient: { isFetching: () => number }) {
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ data: [], meta: {} })),
  );
  vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
});
afterEach(() => {
  resetPatientFile();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('a form over the file opens over a page its person may see (bug 68)', () => {
  it.each([
    ['front_desk', '/edit', 'patient-drawer', 'timeline'],
    ['front_desk', '/check-ins/create', 'check-in-drawer', 'timeline'],
    ['front_desk', '/reviews/create?from=overview', 'review-drawer', 'timeline'],
    ['marketing', '/reviews/create?from=overview', 'review-drawer', 'timeline'],
    ['marketing', '/reviews/create', 'review-drawer', 'timeline'],
    // A page they may see stays the one behind.
    ['front_desk', '/edit?from=visits', 'patient-drawer', 'visits'],
    ['doctor', '/edit', 'patient-drawer', 'overview'],
    ['doctor', '/reviews/create?from=prescriptions', 'review-drawer', 'prescriptions'],
    ['counsellor', '/edit', 'patient-drawer', 'overview'],
    ['owner', '/edit', 'patient-drawer', 'overview'],
  ] as const)(
    '%s, a link straight to %s: %s over %s',
    async (role, path, drawer, section) => {
      const { router, queryClient } = renderPatientFile(at(path), { role });
      expect(await screen.findByTestId(drawer)).toBeInTheDocument();
      await settled(queryClient);
      expect(router.state.location.href).toBe(at(path));
      expect(screen.getByTestId(drawer)).toBeInTheDocument();
      expect(await screen.findByTestId(`patient-section-${section}`)).toBeInTheDocument();
      expect(notifyMock.info).not.toHaveBeenCalled();
    },
  );

  it.each(sectionsOf('front_desk'))(
    'Front desk: the pencil opens the form from %s, and closing goes back there',
    async (section) => {
      const user = userEvent.setup();
      const { router, queryClient } = renderPatientFile(at(`/${section}`), {
        role: 'front_desk',
      });
      await user.click(await screen.findByTestId('patient-rail-edit'));
      const drawer = await screen.findByTestId('patient-drawer');
      await settled(queryClient);
      expect(router.state.location.pathname).toBe(at('/edit'));
      await user.click(within(drawer).getByTestId('patient-drawer-close'));
      await waitFor(() => expect(router.state.location.pathname).toBe(at(`/${section}`)));
    },
  );

  it('Marketing: a saved review goes back to the page behind it, the form gone', async () => {
    const user = userEvent.setup();
    vi.mocked(createReview).mockResolvedValue({
      source: 'google',
      rating: 5,
    } as Awaited<ReturnType<typeof createReview>>);
    const { router } = renderPatientFile(at('/reviews/create?from=notes'), {
      role: 'marketing',
    });
    await user.click(await screen.findByTestId('review-drawer-save'));
    await waitFor(() => expect(router.state.location.pathname).toBe(at('/notes')));
    expect(createReview).toHaveBeenCalledTimes(1);
  });

  it('opens it for an Admin previewing Front desk, over a page Front desk sees', async () => {
    const { router, queryClient } = renderPatientFile(at('/overview'));
    await screen.findByTestId('patient-section-overview');
    act(() => previewPreset(queryClient, 'front_desk'));
    await waitFor(() => expect(router.state.location.pathname).toBe(at('/timeline')));
    await act(() => router.navigate({ href: at('/edit') }));
    await settled(queryClient);
    expect(router.state.location.pathname).toBe(at('/edit'));
    expect(screen.getByTestId('patient-drawer')).toBeInTheDocument();
    expect(screen.getByTestId('patient-section-timeline')).toBeInTheDocument();
  });
});

describe('what stays closed (bug 68)', () => {
  it('Front desk still cannot open Clinical notes', async () => {
    const { router } = renderPatientFile(at('/overview'), { role: 'front_desk' });
    await waitFor(() => expect(router.state.location.pathname).toBe(at('/timeline')));
  });

  it('an Accountant still cannot edit: the form is view only', async () => {
    const { queryClient } = renderPatientFile(at('/edit'), { role: 'accountant' });
    const drawer = await screen.findByTestId('patient-drawer');
    await settled(queryClient);
    expect(within(drawer).queryByTestId('patient-drawer-save')).not.toBeInTheDocument();
    expect(screen.queryByTestId('patient-rail-edit')).not.toBeInTheDocument();
  });

  it('an Accountant still cannot log a review: back to a page they see, and told why', async () => {
    const { router } = renderPatientFile(at('/reviews/create?from=overview'), {
      role: 'accountant',
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(at('/timeline')));
    expect(notifyMock.info).toHaveBeenCalledExactlyOnceWith(
      'You do not have permission to perform this action.',
    );
    expect(screen.queryByTestId('review-drawer')).not.toBeInTheDocument();
  });

  it('a member who may see no page of the file still goes to the list', async () => {
    const { router } = renderPatientFile(at('/edit'), { codes: ['organization:read'] });
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/organization/acme/patients'),
    );
  });
});
