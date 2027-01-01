import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as FeedbackApi from '@/shared/api/app/feedback-api.ts';
import { createCheckIn, createReview } from '@/shared/api/app/feedback-api.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import { attachPatientImage } from '@/shared/api/app/patient-images-api.ts';
import type * as TreatmentsApi from '@/shared/api/app/treatments-api.ts';
import { createTreatment } from '@/shared/api/app/treatments-api.ts';
import { fetchVisit, startVisit } from '@/shared/api/app/visits-api.ts';
import { clearDrafts } from '@/shared/hooks/useKeptDraft/kept-drafts.ts';
import { DOCTOR_NISHA } from '@/tests/utils/appointment-doubles.ts';
import { patientFile, patientRecord } from '@/tests/utils/patient-doubles.ts';

import {
  resetRxWorld,
  rxServerApi,
} from '../../prescriptions/__tests__/integration/prescription-doubles.ts';
import {
  patientFileUrl,
  renderPatientFile,
  resetPatientFile,
} from './patient-file-test-router.tsx';

/*
 * One patient's file after another's (bug 62): the router keeps the layout mounted when only the
 * patient changes, and with both files read nothing else unmounts what was typed.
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
  // The roles the team doubles hold (Doctor): who may be a record's doctor.
  fetchRoleDirectory: (await import('@/tests/utils/app-shell-doubles.ts'))
    .fixtureRoleDirectory,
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
  createCheckIn: vi.fn(),
  createReview: vi.fn(),
}));
vi.mock('@/shared/api/app/treatments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof TreatmentsApi>()),
  listPatientTreatments: vi.fn(async () => []),
  createTreatment: vi.fn(),
}));
vi.mock('@/shared/api/app/visits-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchOpenVisit: vi.fn(async () => null),
  // The server's answer to a named visit of another person (bug 187): none.
  fetchVisit: vi.fn(async () => null),
  startVisit: vi.fn(),
}));
const { enqueue } = vi.hoisted(() => ({ enqueue: vi.fn() }));
vi.mock('@/shared/hooks/useUploadQueue/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useUploadQueue: () => ({ enqueue }),
}));
vi.mock('@/shared/api/app/patient-images-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  attachPatientImage: vi.fn(async () => undefined),
}));
vi.mock('@/shared/api/app/prescriptions-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...(await import('../../prescriptions/__tests__/integration/prescription-doubles.ts'))
    .rxServerApi,
}));

const ASHA = 'pat_asha00000000000000000';
const BHARAT = 'pat_bharat000000000000000';
const asha = (rest: string) => patientFileUrl(ASHA, rest);
const bharat = (rest: string) => patientFileUrl(BHARAT, rest);

const fileOf = (id: string, firstName: string) =>
  patientFile({
    patient: patientRecord({
      id,
      firstName,
      name: `${firstName} Shah`,
      contactId: id.replace('pat_', 'con_'),
    }),
  });

/** Both files read, `rest` and what it reads included, then Asha's on screen — what the bug needs. */
async function openBoth(rest: string, options?: { browser?: boolean }) {
  const user = userEvent.setup();
  const view = renderPatientFile(bharat('/visits'), options);
  await screen.findByTestId('patient-section-visits');
  const go = (href: string) => act(() => view.router.navigate({ href }));
  await go(bharat(rest));
  await waitFor(() => expect(view.queryClient.isFetching()).toBe(0));
  await go(asha('/visits'));
  await screen.findAllByRole('heading', { level: 1, name: 'Asha Shah' });
  await go(asha(rest));
  const at = () => view.router.state.location.pathname;
  return { ...view, user, go, at };
}

const box = (id: string) => screen.findByTestId<HTMLInputElement>(id);

/** The prescription's one row. */
const rxRows = () => screen.getByTestId('rx-items-row');

/** Each drawer of the file: its route, what is typed for Asha, and what an empty one shows. */
const DRAWERS: readonly {
  name: string;
  path: string;
  drawer: string;
  type: (user: UserEvent) => Promise<void>;
  expectEmpty: () => Promise<void>;
}[] = [
  {
    name: 'New prescription',
    path: '/prescriptions/create',
    drawer: 'rx-drawer',
    type: async (user) => {
      const line = await screen.findByRole('combobox', { name: 'Quick add' });
      await user.type(line, 'azithral 1-0-0 3d');
      await screen.findByText(/4 in stock/);
      await user.keyboard('{Enter}');
      expect(rxRows()).toHaveTextContent('Azithral 500');
    },
    expectEmpty: async () => {
      await screen.findByRole('combobox', { name: 'Quick add' });
      // One blank row, as a new prescription opens.
      expect(rxRows()).not.toHaveTextContent('Azithral 500');
    },
  },
  {
    name: 'New treatment',
    path: '/treatments/create',
    drawer: 'treatment-drawer',
    type: async (user) => user.type(await box('treatment-drawer-name'), 'Peel for Asha'),
    expectEmpty: async () =>
      expect(await box('treatment-drawer-name')).not.toHaveValue('Peel for Asha'),
  },
  {
    name: 'New check-in',
    path: '/check-ins/create',
    drawer: 'check-in-drawer',
    type: async (user) => {
      await user.click(await box('check-in-drawer-feel-better'));
      await user.click(await box('check-in-drawer-score-7'));
      await user.type(await box('check-in-drawer-now'), 'Itching stopped');
    },
    expectEmpty: async () => expect(await box('check-in-drawer-now')).toHaveValue(''),
  },
  {
    name: 'Log a review',
    path: '/reviews/create',
    drawer: 'review-drawer',
    type: async (user) => {
      await user.click(await box('review-drawer-step-details-trigger'));
      await user.type(await box('review-drawer-link'), 'https://g.page/asha');
    },
    expectEmpty: async () => {
      const user = userEvent.setup();
      await user.click(await box('review-drawer-step-details-trigger'));
      expect(await box('review-drawer-link')).toHaveValue('');
    },
  },
];

beforeEach(() => {
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  resetRxWorld({
    medicines: [
      {
        id: 'med_azithral000000000000',
        name: 'Azithral 500',
        composition: null,
        stock: 4,
      },
    ],
  });
  // What a section behind asks for and no test here is about: nothing yet.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ data: [], meta: {} })),
  );
  vi.mocked(fetchPatientFile).mockImplementation(async (id) =>
    fileOf(id, id === ASHA ? 'Asha' : 'Bharat'),
  );
});
afterEach(() => {
  clearDrafts();
  resetPatientFile();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('another patient’s file starts empty (bug 62)', () => {
  it.each(DRAWERS)(
    '$name: asks before leaving, then opens empty for the next patient',
    async ({ path, drawer, type, expectEmpty }) => {
      const { user, router, at } = await openBoth(path);
      await type(user);
      act(() => void router.navigate({ href: bharat(path) }));
      await user.click(await screen.findByTestId('confirm-accept'));
      await waitFor(() => expect(at()).toBe(bharat(path)));
      // The next file is on screen, not only in the URL.
      await waitFor(() => expect(screen.getAllByText('Bharat Shah')).not.toHaveLength(0));
      await screen.findByTestId(drawer);
      await expectEmpty();
    },
  );

  it('keeps what was typed when the member answers "Keep editing"', async () => {
    const { user, router, at } = await openBoth('/check-ins/create');
    await user.type(await box('check-in-drawer-now'), 'Itching stopped');
    act(() => void router.navigate({ href: bharat('/check-ins/create') }));
    await user.click(await screen.findByTestId('confirm-cancel'));
    expect(at()).toBe(asha('/check-ins/create'));
    expect(await box('check-in-drawer-now')).toHaveValue('Itching stopped');
  });

  it('starts empty after the browser’s Back between two files', async () => {
    const { user, go, router, at } = await openBoth('/check-ins/create', {
      browser: true,
    });
    await go(bharat('/check-ins/create'));
    await user.type(await box('check-in-drawer-now'), 'For Bharat');
    act(() => router.history.back());
    await user.click(await screen.findByTestId('confirm-accept'));
    await waitFor(() => expect(at()).toBe(asha('/check-ins/create')));
    expect(await box('check-in-drawer-now')).toHaveValue('');
  });

  it('keeps a team note typed for one patient on their own file, and only there', async () => {
    const { user, go, router, at } = await openBoth('/notes');
    await user.type(await box('patient-notes-input'), 'Asked for a discount');
    await go(asha('/visits'));
    await go(asha('/notes'));
    expect(await box('patient-notes-input')).toHaveValue('Asked for a discount');
    await go(bharat('/notes'));
    expect(await box('patient-notes-input')).toHaveValue('');
    act(() => router.history.back());
    await waitFor(() => expect(at()).toBe(asha('/notes')));
    expect(await box('patient-notes-input')).toHaveValue('Asked for a discount');
  });

  it.each([
    ['the smart note', '/timeline', 'overview-smart-note'],
    ['a Clinical notes box', '/overview', 'clinical-card-complaints-input'],
  ])(
    'keeps %s typed for one patient on their own file, and only there',
    async (_name, section, id) => {
      const { user, go } = await openBoth(section);
      await go(bharat(section));
      await user.type(await box(id), 'Dark spots');
      await go(asha(section));
      expect(await box(id)).toHaveValue('');
      await go(bharat(section));
      expect(await box(id)).toHaveValue('Dark spots');
    },
  );

  it('mounts a new body per patient, and the same one across one patient’s sections', async () => {
    const { go } = await openBoth('/visits');
    const body = screen.getByTestId('patient-rail');
    await go(asha('/notes'));
    expect(screen.getByTestId('patient-rail')).toBe(body);
    const reads = vi.mocked(fetchPatientFile).mock.calls.length;
    vi.mocked(fetchPatientFile).mockReturnValue(new Promise(() => undefined));
    await go(bharat('/notes'));
    // Both files are read: the next one is there at once, no skeleton first.
    const next = screen.getByTestId('patient-rail');
    expect(next).not.toBe(body);
    expect(within(next).getByText('Bharat Shah')).toBeInTheDocument();
    expect(vi.mocked(fetchPatientFile).mock.calls.length - reads).toBeLessThanOrEqual(1);
  });
});

describe('photos picked for one patient', () => {
  it('are filed for them when the picker answers over the next patient’s file', async () => {
    const { user, go } = await openBoth('/images');
    await user.click(await box('patient-section-primary'));
    await go(bharat('/images'));
    await user.upload(
      screen.getByTestId('patient-photos-input'),
      new File(['jpg'], 'face.jpg', { type: 'image/jpeg' }),
    );
    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1));
    const [, handlers] = enqueue.mock.calls[0] as [
      File[],
      { onUploaded: (key: string, file: File) => Promise<void> },
    ];
    await handlers.onUploaded('key', new File([], 'face.jpg'));
    expect(attachPatientImage).toHaveBeenCalledWith(
      expect.objectContaining({ patientId: ASHA }),
    );
  });
});

describe('a save answered after the next patient’s file opened (slow internet)', () => {
  /** A saved record of Asha's, as far as a drawer's own words read it. */
  const LATE = { id: 'late', patientId: ASHA, sessionNumber: 1, nextOfferingIds: [] };
  /** What each drawer's save calls, held until `answer`. */
  const SAVES = [
    { ...DRAWERS[0], call: rxServerApi.createPrescription },
    { ...DRAWERS[1], call: vi.mocked(createTreatment) },
    { ...DRAWERS[2], call: vi.mocked(createCheckIn) },
    { ...DRAWERS[3], call: vi.mocked(createReview) },
  ] as const;

  it.each(SAVES)(
    '$name: is saved for the first patient and leaves the second’s file as it is',
    async ({ path = '', drawer = '', type, call }) => {
      let answer: () => void = () => undefined;
      const answered = new Promise<void>((resolve) => {
        answer = resolve;
      });
      const server = call.getMockImplementation() as
        ((input: never) => Promise<never>) | undefined;
      call.mockImplementationOnce(async (input: never) => {
        await answered;
        // The prescriptions' stand-in saves it; the others answer the record.
        return server ? server(input) : (LATE as never);
      });
      const { user, go, at } = await openBoth(path);
      await type?.(user);
      await user.click(await box(`${drawer}-save`));
      await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
      expect(JSON.stringify(call.mock.calls[0])).toContain(ASHA);

      await go(bharat('/notes'));
      await user.type(await box('patient-notes-input'), 'For Bharat');
      await act(async () => {
        answer();
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(notifyMock.success).toHaveBeenCalled();
      expect(at()).toBe(bharat('/notes'));
      expect(await box('patient-notes-input')).toHaveValue('For Bharat');
    },
  );

  it('Start visit: opens the flow in the first patient’s file only', async () => {
    let answer: () => void = () => undefined;
    vi.mocked(startVisit).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve('checked_in');
        }),
    );
    const { user, go, at } = await openBoth('/visits');
    await user.click(await box('patient-file-start-visit'));
    await waitFor(() => expect(startVisit).toHaveBeenCalledTimes(1));
    await go(bharat('/visits'));
    await act(async () => {
      answer();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(at()).toBe(bharat('/visits'));
  });
});

describe('a link naming one patient’s visit (bug 187)', () => {
  const ASHA_VISIT = 'appt_ashapeel0000000000000';

  it('opens in another patient’s file without the flow — never their own visit instead', async () => {
    const { go, router } = await openBoth('/visits');
    await go(bharat(`/timeline?visit=open&appointment=${ASHA_VISIT}&from=today`));
    // The visit is asked for as Bharat's person's: the server's booking is Asha's, so none.
    await waitFor(() =>
      expect(fetchVisit).toHaveBeenCalledWith({
        appointmentId: ASHA_VISIT,
        contactId: 'con_bharat000000000000000',
      }),
    );
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(router.state.location.pathname).toBe(bharat('/timeline'));
    expect(screen.queryByTestId('visit-flow')).not.toBeInTheDocument();
  });
});
