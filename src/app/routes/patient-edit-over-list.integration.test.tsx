import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  NOW,
  type PatientsWorld,
  seededPatientsWorld,
} from '@/pages/organization/$organizationSlug/patients/__tests__/integration/patients-test-data.ts';
import { validatePatientsSearch } from '@/pages/organization/$organizationSlug/patients/patients.search.ts';
import { PatientsPage } from '@/pages/organization/$organizationSlug/patients/PatientsPage.tsx';
import type { Role } from '@/shared/api/app/app-schema.ts';
import type * as PatientsApi from '@/shared/api/app/patients-api.ts';
import { updatePatient } from '@/shared/api/app/patients-api.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';

import { CrossRoomDialogs } from './CrossRoomDialogs.tsx';
import { handOverToReferrer } from './dialog-routes.ts';

/*
 * Edit patient from the Patients list (bug 68): the form opens over the list, which stays mounted
 * behind it — its filters, its pages and its scroll as they were on every way out.
 */

const world = vi.hoisted(() => ({}) as PatientsWorld);
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => {
  const { patientsApiDouble } =
    await import('@/pages/organization/$organizationSlug/patients/__tests__/integration/patients-test-data.ts');
  return { ...(await importOriginal<typeof PatientsApi>()), ...patientsApiDouble(world) };
});
vi.mock('@/core/security/gateway.ts', () => ({
  gatewayFromManifest: () => async () => undefined,
}));

const LIST = '/organization/acme/patients';
const FILTERED = `${LIST}?types=aesthetic&sort=name`;

/** The list, its cross-room host as the org shell mounts it, and a stand-in for the file. */
function openList(url = FILTERED, role: Role = 'front_desk') {
  signInTestMember();
  useOrganizationStore.getState().setPermissions([...PRESET_CODES[role]]);
  const root = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <CrossRoomDialogs />
      </>
    ),
  });
  const before = createRoute({
    getParentRoute: () => root,
    path: '/organization/$organizationSlug/today',
    component: () => <p>today</p>,
  });
  const list = createRoute({
    getParentRoute: () => root,
    path: LIST.replace('acme', '$organizationSlug'),
    validateSearch: validatePatientsSearch,
    component: PatientsPage,
  });
  const edit = createRoute({
    getParentRoute: () => root,
    path: `${LIST.replace('acme', '$organizationSlug')}/$patientId/edit`,
    beforeLoad: ({ location }) => handOverToReferrer(location),
    component: () => <p>the patient file</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([before, list, edit]),
    history: createMemoryHistory({
      initialEntries: ['/organization/acme/today', url],
      initialIndex: 1,
    }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, user: userEvent.setup() };
}

/** The first row's pencil pressed: the form is over the list. */
async function pressPencil(user: UserEvent) {
  const [row] = await screen.findAllByTestId('patients-table-row');
  await user.click(
    await within(row as HTMLElement).findByTestId('patients-row-action-edit'),
  );
  return screen.findByTestId('patient-drawer');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  Object.assign(world, seededPatientsWorld());
});
afterEach(() => {
  vi.useRealTimers();
  useOrganizationStore.getState().clearOrganization();
});

const WAYS_OUT: readonly [string, (user: UserEvent) => Promise<void>][] = [
  [
    'Save',
    async (user) => {
      await user.type(await screen.findByLabelText(/First name/), 'a');
      await user.click(screen.getByTestId('patient-drawer-save'));
      await waitFor(() => expect(updatePatient).toHaveBeenCalled());
    },
  ],
  ['Cancel', (user) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
  ['Esc', (user) => user.keyboard('{Escape}')],
  ['×', (user) => user.click(screen.getByTestId('patient-drawer-close'))],
];

describe('Edit patient over the Patients list (bug 68)', () => {
  it.each(WAYS_OUT)('%s goes back to the list as it was', async (_name, leave) => {
    const { router, user } = openList();
    const page = await screen.findByTestId('patients-page');
    const { search } = router.state.location;
    await pressPencil(user);
    // The link to share is the form's own.
    expect(router.history.location.pathname).toMatch(/\/patients\/pat_\w+\/edit$/);
    await leave(user);
    await waitFor(() =>
      expect(screen.queryByTestId('patient-drawer')).not.toBeInTheDocument(),
    );
    expect(router.history.location.href).toBe(router.state.location.href);
    expect(router.state.location.pathname).toBe(LIST);
    expect(router.state.location.search).toEqual(search);
    // The same page all along: its scroll and its loaded pages never left.
    expect(screen.getByTestId('patients-page')).toBe(page);
  });

  it.each(['owner', 'admin', 'doctor', 'therapist', 'counsellor'] as const)(
    'does so for a %s too',
    async (role) => {
      const { router, user } = openList(FILTERED, role);
      await pressPencil(user);
      await user.click(screen.getByTestId('patient-drawer-close'));
      await waitFor(() =>
        expect(screen.queryByTestId('patient-drawer')).not.toBeInTheDocument(),
      );
      expect(router.state.location.pathname).toBe(LIST);
    },
  );

  it('keeps the form and what was typed when the right to edit goes (bug 45)', async () => {
    const { router, user } = openList();
    await pressPencil(user);
    await user.type(await screen.findByLabelText(/First name/), 'x');
    const typed = screen.getByLabelText<HTMLInputElement>(/First name/).value;
    act(() =>
      useOrganizationStore
        .getState()
        .setPermissions(
          PRESET_CODES.front_desk.filter((code) => code !== 'patient:update'),
        ),
    );
    expect(screen.getByLabelText(/First name/)).toHaveValue(typed);
    expect(screen.queryByTestId('patient-drawer-save')).not.toBeInTheDocument();
    expect(router.history.location.pathname).toMatch(/\/edit$/);
    expect(router.state.location.pathname).toBe(LIST);
  });

  it('the browser’s Back does not open the form again', async () => {
    const { router, user } = openList();
    await pressPencil(user);
    await user.click(screen.getByTestId('patient-drawer-close'));
    await waitFor(() =>
      expect(screen.queryByTestId('patient-drawer')).not.toBeInTheDocument(),
    );
    for (let step = 0; step < 2; step += 1) {
      act(() => router.history.back());
      await waitFor(() => expect(router.state.status).toBe('idle'));
      expect(screen.queryByTestId('patient-drawer')).not.toBeInTheDocument();
      expect(screen.queryByText('the patient file')).not.toBeInTheDocument();
    }
  });

  it('opens over the list from a shared link that names it, and nowhere else', async () => {
    const id = world.patients[0]?.id ?? '';
    const named = openList(`${LIST}/${id}/edit?from=patients`);
    expect(await screen.findByTestId('patient-drawer')).toBeInTheDocument();
    expect(named.router.state.location.pathname).toBe(LIST);
  });

  it.each(['payments', 'visits', 'https://evil.example', '//evil.example', 'today'])(
    'stays on the file for `from=%s`',
    async (from) => {
      const id = world.patients[0]?.id ?? '';
      const { router } = openList(`${LIST}/${id}/edit?from=${encodeURIComponent(from)}`);
      expect(await screen.findByText('the patient file')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(`${LIST}/${id}/edit`);
    },
  );
});
