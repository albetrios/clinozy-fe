import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Role } from '@/shared/api/app/app-schema.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import { DOCTOR_NISHA } from '@/tests/utils/appointment-doubles.ts';
import { patientFile, TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';

import {
  patientFileUrl,
  renderPatientFile,
  resetPatientFile,
} from './patient-file-test-router.tsx';

/*
 * What the file says of a person's whole record when the lists are over the reader's branches only
 * (bug 72): clinozy-be says it in `meta.covers_every_branch`, stubbed here at the API.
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

/** What the server answers of the clinic's branches; undefined = a server without the field. */
let covers: boolean | undefined;
/** What is due, in rupees, over the invoices the reader sees. */
let due: number;

const COVERED_LISTS = ['/app/invoices', '/app/payments', '/app/appointments'];

/** Every list empty, the three a branch limits with the flag. */
function answer(input: RequestInfo | URL): Response {
  const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
  const path = url.pathname.replace('/api/v1', '');
  const pagination = { per_page: 50, next: null, has_more: false, estimated_total: 0 };
  return Response.json({
    data: [],
    meta: {
      request_id: 'req',
      pagination,
      ...(path === '/app/invoices' ? { due_total: due, paid_total: 0 } : {}),
      ...(COVERED_LISTS.includes(path) && covers !== undefined
        ? { covers_every_branch: covers }
        : {}),
    },
  });
}

const at = (rest: string) => patientFileUrl(TEST_PATIENT_ID, rest);

/** The file on its Overview, every read answered. */
async function openAt(rest: string, role: Role = 'front_desk') {
  const view = renderPatientFile(at(rest), { role });
  await screen.findByTestId(`patient-section-${rest.slice(1)}`);
  await screen.findByRole('region', { name: 'Up next' });
  await waitFor(() => expect(view.queryClient.isFetching()).toBe(0));
  return { ...view, rail: screen.getByTestId('patient-rail') };
}

beforeEach(() => {
  covers = undefined;
  due = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => answer(input)),
  );
  vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
});
afterEach(() => {
  resetPatientFile();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** Words that speak for the whole clinic. */
const WHOLE_CLINIC =
  /All paid|No invoices yet|No payments yet|No visits yet|No appointments yet|No upcoming visit/;

describe('someone who sees some branches (bug 72)', () => {
  // Closed branches count: the server says false for them too.
  it.each([
    ['one-branch Front desk', 'front_desk'],
    ['staff of every open branch, one closed', 'doctor'],
  ] as const)(
    '%s: the side panel and the Overview say "at your branch"',
    async (_who, role) => {
      covers = false;
      const { rail } = await openAt('/timeline', role);
      expect(rail).toHaveTextContent('Nothing due at your branch');
      expect(rail).toHaveTextContent('Not booked at your branch');
      expect(screen.getByTestId('overview-card-visits')).toHaveTextContent(
        'No visits at your branch',
      );
      expect(screen.getByTestId('overview-card-billing')).toHaveTextContent(
        'No invoices at your branch',
      );
      expect(document.body).not.toHaveTextContent(WHOLE_CLINIC);
      // Nothing tells them another branch has something.
      expect(document.body).not.toHaveTextContent(/other branch|another branch/i);
    },
  );

  it.each([
    ['/invoices', 'No invoices at your branch'],
    ['/payments', 'No payments at your branch'],
    ['/visits', 'No appointments at your branch'],
  ])('%s says "%s"', async (section, words) => {
    covers = false;
    await openAt(section);
    expect(
      await within(screen.getByTestId(`patient-section-${section.slice(1)}`)).findByText(
        words,
      ),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(WHOLE_CLINIC);
  });

  it('says the amount is their branch’s when something is due', async () => {
    covers = false;
    due = 4800;
    const { rail } = await openAt('/timeline');
    const card = within(rail).getByTestId('patient-rail-due').closest('[data-slot]');
    expect(card).toHaveTextContent('at your branch');
    expect(screen.getByTestId('overview-card-billing')).toHaveTextContent(
      'at your branch',
    );
  });

  it('says it when Payment finds nothing to receive', async () => {
    covers = false;
    const user = userEvent.setup();
    await openAt('/timeline');
    await user.click(screen.getByTestId('patient-file-add'));
    await user.click(await screen.findByTestId('patient-file-add-menu-payment'));
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Nothing due for Priya Shah at your branch',
    );
  });
});

describe('who sees every branch, and an older server, read as before (bug 72)', () => {
  it.each([
    ['an Owner', 'owner', true],
    ['staff of every branch', 'counsellor', true],
    ['the one branch’s staff in a one-branch clinic', 'front_desk', true],
    ['a server without the field', 'front_desk', undefined],
  ] as const)('%s', async (_who, role, flag) => {
    covers = flag;
    const { rail, router } = await openAt('/timeline', role);
    expect(rail).toHaveTextContent('All paid · nothing due');
    expect(rail).toHaveTextContent('Not booked');
    expect(rail).toHaveTextContent('No upcoming visit');
    expect(screen.getByTestId('overview-card-visits')).toHaveTextContent('No visits yet');
    expect(screen.getByTestId('overview-card-billing')).toHaveTextContent(
      'No invoices yet',
    );
    for (const [section, words] of [
      ['invoices', 'No invoices yet'],
      ['payments', 'No payments yet'],
      ['visits', 'No appointments yet'],
    ] as const) {
      await router.navigate({ href: at(`/${section}`) });
      expect(
        await within(await screen.findByTestId(`patient-section-${section}`)).findByText(
          words,
        ),
      ).toBeInTheDocument();
    }
    expect(document.body).not.toHaveTextContent('at your branch');
  });

  it('shows what is due without a word of branches', async () => {
    covers = true;
    due = 4800;
    const { rail } = await openAt('/timeline');
    expect(within(rail).getByTestId('patient-rail-due')).toHaveTextContent('₹ ••••');
    expect(document.body).not.toHaveTextContent('at your branch');
  });
});
