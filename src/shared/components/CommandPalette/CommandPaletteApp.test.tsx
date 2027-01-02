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
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PageManifest } from '@/lib/routes/page-manifest.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import type * as CommandSearchApiModule from '@/shared/api/app/command-search-api.ts';
import type {
  CommandSearchPeople,
  CommandSearchPerson,
  CommandSearchResult,
} from '@/shared/api/app/command-search-contracts.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { CROSS_ROOM_PARAM } from '@/shared/app/app-referrer.ts';
import { APP_SECTION_ORDER } from '@/shared/app/app-sections.ts';
import type { AuthUser } from '@/shared/auth/types.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { useUIStore } from '@/shared/store/useUIStore/index.ts';
import type * as MyOrganizationSummariesModule from '@/shared/tenancy/my-organization-summaries.ts';
import {
  holdPreset,
  PRESET_CODES,
  previewPreset,
} from '@/tests/utils/app-preset-codes.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi, withoutBidiMarks } from '@/tests/utils/bidi-marks.ts';

import { CommandPalette } from './CommandPalette.tsx';

/*
 * The command menu inside an organization (KICKOFF §6.0, L-28) on a real
 * router with the ten rooms' manifests — the nav, the codes and View-as run for
 * real; the search is clinozy-be's contacts search (`GET /app/contacts?q=`,
 * D158) over the people below.
 */

const tier = vi.hoisted(() => ({ current: 'desktop' as 'phone' | 'tablet' | 'desktop' }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => tier.current,
  readViewportTier: () => tier.current,
}));
const { logoutMock } = vi.hoisted(() => ({ logoutMock: vi.fn() }));
vi.mock('@/shared/auth/service.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  logout: logoutMock,
}));
vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({
  useMeContext: () => ({ data: { activeOrganization: { type: 'TEAM' } } }),
}));
/** A person the contacts search knows. */
const person = (
  key: string,
  name: string,
  overrides: Partial<CommandSearchPerson> = {},
): CommandSearchPerson => ({
  id: `con_${key.padEnd(21, '0')}`,
  name,
  contactNumber: 1000,
  phone: '+919825043212',
  patientId: null,
  patientNumber: null,
  openLeadId: null,
  ...overrides,
});

/** A patient (#3508), a person with only an open lead, one with neither, and a second patient. */
const DHARTI = person('dharti', 'Dharti Galani', {
  contactNumber: 1204,
  patientId: 'pat_dharti0000000000000000',
  patientNumber: 3508,
});
const RAVI = person('ravi', 'Ravi Galani', {
  contactNumber: 1310,
  phone: '+919825044120',
  openLeadId: 'lead_ravi00000000000000000',
});
const NEHA = person('neha', 'Neha Galani', { contactNumber: 1402 });
const PRONOTI = person('pronoti', 'Pronoti Sen', {
  contactNumber: 1500,
  patientId: 'pat_pronoti000000000000000',
  patientNumber: 3430,
});
const MEENA = person('meena', 'Meena Kapoor', {
  contactNumber: 1601,
  phone: '+919825011301',
  patientId: 'pat_meena00000000000000000',
  patientNumber: 3601,
});
const MEENAKSHI = person('meenakshi', 'Meenakshi Iyer', {
  contactNumber: 1602,
  phone: '+919825011302',
  patientId: 'pat_meenakshi0000000000000',
  patientNumber: 3602,
});
/** Eight leads named Priya ahead of the one patient (bug 170): a name-sorted page of 8 holds no patient. */
const PRIYA_LEADS = [
  'Agarwal',
  'Bhatt',
  'Chopra',
  'Desai',
  'Gupta',
  'Iyer',
  'Jain',
  'Joshi',
].map((surname, index) =>
  person(`priya${surname.toLowerCase()}`, `Priya ${surname}`, {
    contactNumber: 1700 + index,
    openLeadId: `lead_priya${surname.toLowerCase()}`.padEnd(26, '0'),
  }),
);
const PRIYA_ZAVERI = person('priyazaveri', 'Priya Zaveri', {
  contactNumber: 1710,
  patientId: 'pat_priyazaveri00000000000',
  patientNumber: 3710,
});
/** Eight patients named Kiran ahead of the one lead (View-as a role with Leads alone). */
const KIRAN_PATIENTS = ['Amin', 'Bose', 'Dave', 'Iyer', 'Jha', 'Mody', 'Naik', 'Pal'].map(
  (surname, index) =>
    person(`kiran${surname.toLowerCase()}`, `Kiran ${surname}`, {
      contactNumber: 1800 + index,
      patientId: `pat_kiran${surname.toLowerCase()}`.padEnd(26, '0'),
      patientNumber: 3800 + index,
    }),
);
const KIRAN_ZALA = person('kiranzala', 'Kiran Zala', {
  contactNumber: 1810,
  openLeadId: 'lead_kiranzala00000000000',
});
const PEOPLE = [
  DHARTI,
  RAVI,
  NEHA,
  PRONOTI,
  MEENA,
  MEENAKSHI,
  ...PRIYA_LEADS,
  PRIYA_ZAVERI,
  ...KIRAN_PATIENTS,
  KIRAN_ZALA,
];

/**
 * Holds the answer to a query until the test lets it go (`null` answers at once); `server` is
 * what changed on clinozy-be meanwhile — people removed or added — and `override` a whole answer.
 */
const { answers, peopleAsked } = vi.hoisted(() => ({
  answers: {
    hold: null as ((query: string) => Promise<void>) | null,
    gone: new Set<string>(),
    added: [] as CommandSearchPerson[],
    override: null as CommandSearchResult | null,
  },
  peopleAsked: vi.fn<(people: CommandSearchPeople | undefined) => void>(),
}));

// `GET /app/contacts?q=`: a name part starting with the query, best match first, eight at most
// (`is_patient=true` keeps the patients, `has_open_lead=true` the leads); the minimum is the real
// module's. The server answers from what it has when asked.
vi.mock('@/shared/api/app/command-search-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof CommandSearchApiModule>();
  return {
    ...actual,
    searchAppCommands: async (
      query: string,
      { people }: { people?: CommandSearchPeople } = {},
    ) => {
      peopleAsked(people);
      const override = answers.override;
      const known = [...PEOPLE, ...answers.added].filter(
        (hit) => !answers.gone.has(hit.id),
      );
      await answers.hold?.(query);
      if (override) return override;
      const q = query.trim().toLowerCase();
      const found = known.filter(
        ({ name, phone, patientId, openLeadId }) =>
          (people !== 'patients' || patientId !== null) &&
          (people !== 'leads' || openLeadId !== null) &&
          (phone.endsWith(q) ||
            name
              .toLowerCase()
              .split(' ')
              .some((part) => part.startsWith(q))),
      );
      return {
        people: found.slice(0, actual.COMMAND_SEARCH_LIMIT),
        hasMore: found.length > actual.COMMAND_SEARCH_LIMIT,
      };
    },
  };
});
vi.mock('@/shared/tenancy/my-organization-summaries.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof MyOrganizationSummariesModule>()),
  useMyOrganizationSummaries: () => ({ data: [], isPending: false }),
}));

// The patient file the menu may open over (`patients/$patientId`): Dharti's, already read.
vi.mock('@/shared/hooks/usePatientFile/index.ts', () => ({
  usePatientFile: (patientId?: string) => ({
    data:
      patientId === 'pat_dharti0000000000000000'
        ? {
            patient: {
              id: 'pat_dharti0000000000000000',
              firstName: 'Dharti',
              lastName: 'Galani',
              seq: 3508,
              phone: '+919825043212',
            },
          }
        : undefined,
  }),
}));

const ORG = '/organization/$organizationSlug';

function roomRoute(
  parent: Parameters<typeof createRoute>[0]['getParentRoute'],
  section: string,
) {
  const manifest: PageManifest = {
    segment: section,
    path: `${ORG}/${section}`,
    title: section,
    testId: `${section}-page`,
    permission: 'organization:read',
    module: `app-${section}`,
    kind: 'leaf',
    children: [],
    nav: { id: section, section },
  };
  return createRoute({
    getParentRoute: parent,
    path: section,
    staticData: { manifest },
    component: () => null,
  });
}

async function renderMenu(path = '/organization/acme/today') {
  const root = createRootRoute({ component: () => <Outlet /> });
  const organization = createRoute({
    getParentRoute: () => root,
    path: ORG,
    component: () => (
      <>
        <CommandPalette />
        <Outlet />
      </>
    ),
  });
  const rooms = APP_SECTION_ORDER.map((section) =>
    roomRoute(() => organization, section),
  );
  const patientFile = createRoute({
    getParentRoute: () => organization,
    path: 'patients/$patientId',
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([organization.addChildren([...rooms, patientFile])]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  const utils = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole('combobox', { name: 'Search' });
  return { ...utils, router, user, client };
}

/** The member holding the `role` preset's codes. */
function signIn(role: Role) {
  holdPreset(role);
}

const search = () => screen.getByRole('combobox', { name: 'Search' });
const group = (id: string) => screen.queryByTestId(`command-palette-group-${id}`);
const rowIds = (id: string, prefix: string) =>
  within(group(id) ?? document.createElement('div'))
    .queryAllByRole('option')
    .map((row) => row.dataset.testid?.replace(prefix, ''));
const peopleShown = () => rowIds('people', 'command-palette-person-');
const activeRow = () =>
  screen
    .getAllByRole('option')
    .find((row) => row.getAttribute('aria-selected') === 'true');

beforeEach(() => {
  answers.hold = null;
  answers.gone.clear();
  answers.added = [];
  answers.override = null;
  peopleAsked.mockClear();
  tier.current = 'desktop';
  logoutMock.mockReset().mockResolvedValue(undefined);
  useAuthStore.setState({
    user: { id: 'usr_1', email: 'o@e.com', role: 'user' } as AuthUser,
  });
  useUIStore.setState({ commandPaletteOpen: true });
  signIn('owner');
});
afterEach(() => {
  act(() => {
    useUIStore.setState({ commandPaletteOpen: false, previewRole: null });
  });
  useOrganizationStore.getState().clearPermissions();
});

const ALL_ACTIONS = [
  'new-lead',
  'new-appointment',
  'new-patient',
  'new-receipt',
  'open-tasks',
];
/** A prescriber's actions: "Write prescription" after New patient (feat-prescription-composer). */
const PRESCRIBER_ACTIONS = [
  'new-lead',
  'new-appointment',
  'new-patient',
  'write-prescription',
  'new-receipt',
  'open-tasks',
];

/** What each preset is offered by its codes (`PRESET_CODES`; KICKOFF §3.7). */
const BY_ROLE: Record<Role, { actions: string[]; goTo: string[]; people: string[] }> = {
  owner: {
    actions: PRESCRIBER_ACTIONS,
    goTo: ['leads', 'appointments', 'patients', 'stock'],
    people: [DHARTI.id, RAVI.id],
  },
  admin: {
    actions: PRESCRIBER_ACTIONS,
    goTo: ['leads', 'appointments', 'patients', 'stock'],
    people: [DHARTI.id, RAVI.id],
  },
  doctor: {
    actions: [
      'new-lead',
      'new-appointment',
      'new-patient',
      'write-prescription',
      'open-tasks',
    ],
    goTo: ['leads', 'appointments', 'patients', 'payments'],
    people: [DHARTI.id, RAVI.id],
  },
  therapist: {
    actions: ['new-appointment', 'new-patient', 'open-tasks'],
    goTo: ['appointments', 'patients', 'stock', 'tasks'],
    people: [DHARTI.id],
  },
  front_desk: {
    actions: ALL_ACTIONS,
    goTo: ['leads', 'appointments', 'patients', 'stock'],
    people: [DHARTI.id, RAVI.id],
  },
  counsellor: {
    actions: ALL_ACTIONS,
    goTo: ['leads', 'appointments', 'patients', 'payments'],
    people: [DHARTI.id, RAVI.id],
  },
  pharmacist: {
    actions: ['new-receipt', 'open-tasks'],
    goTo: ['appointments', 'patients', 'stock', 'payments'],
    people: [DHARTI.id],
  },
  accountant: {
    actions: ['new-receipt'],
    goTo: ['patients', 'stock', 'payments', 'offerings'],
    people: [DHARTI.id],
  },
  marketing: {
    actions: ['new-lead', 'open-tasks'],
    goTo: ['leads', 'patients', 'tasks', 'offerings'],
    people: [DHARTI.id, RAVI.id],
  },
};

describe('the command menu per role (L-28 acceptance)', () => {
  it.each(Object.keys(BY_ROLE) as Role[])(
    '%s sees the actions, rooms and results its access allows',
    async (role) => {
      signIn(role);
      const { user } = await renderMenu();
      const expected = BY_ROLE[role];

      // "Actions" from the start, each where the role may create (or view Tasks).
      await waitFor(() =>
        expect(rowIds('actions', 'command-palette-action-')).toEqual(expected.actions),
      );

      // "Go to" once typing: the rooms it can view, at most four, never Today.
      await user.type(search(), 's');
      expect(rowIds('go-to', 'command-palette-go-to-')).toEqual(expected.goTo);

      // People once the contacts search takes the query: those the role can open — a patient
      // file with Patients view, a lead with Leads view; Neha, with neither, never.
      await user.clear(search());
      await user.type(search(), 'gal');
      await waitFor(() => expect(peopleShown()).toEqual(expected.people), {
        timeout: 3000,
      });
    },
  );

  it('narrows to the View-as role while a preview runs', async () => {
    const { client } = await renderMenu();
    expect(await screen.findByTestId('command-palette-action-new-receipt')).toBeVisible();

    act(() => previewPreset(client, 'doctor'));

    await waitFor(() =>
      expect(screen.queryByTestId('command-palette-action-new-receipt')).toBeNull(),
    );
    expect(screen.getByTestId('command-palette-action-new-lead')).toBeVisible();
  });
});

describe('the command menu (KICKOFF §6.0; _patterns.md:195–207)', () => {
  it('draws the design: "Command menu", the search row with esc, Results and the footer', async () => {
    await renderMenu();

    expect(screen.getByRole('dialog', { name: 'Command menu' })).toBeVisible();
    expect(await screen.findByRole('combobox', { name: 'Search' })).toHaveAttribute(
      'placeholder',
      'Search or jump to…',
    );
    expect(search()).toHaveFocus();
    expect(screen.getByText('esc')).toHaveAttribute('data-slot', 'kbd');
    expect(screen.getByRole('listbox', { name: 'Results' })).toBeVisible();
    const footer = screen.getByTestId('command-palette-footer');
    expect(footer).toHaveTextContent('↑↓move↵open');
    expect(within(footer).getByTestId('command-palette-hint')).toHaveTextContent(
      'Type 3+ letters or 4+ digits to search people',
    );
  });

  it('opens on "Actions" alone, each with its room, the first row active', async () => {
    await renderMenu();

    const actions = await screen.findByTestId('command-palette-group-actions');
    expect(within(actions).getByText('Actions')).toBeVisible();
    expect(
      within(actions)
        .getAllByRole('option')
        .map((row) => row.textContent),
    ).toEqual([
      'New leadLeads',
      'New appointmentAppointments',
      'New patientPatients',
      'Write prescriptionPatients',
      'New receiptPayments',
      'Open tasksTasks',
    ]);
    expect(activeRow()).toHaveTextContent('New lead');
    // The platform rows wait for a query.
    expect(screen.queryByText('Log out')).toBeNull();
    expect(group('go-to')).toBeNull();
  });

  it('filters the actions by what is typed and lists "Go to" rooms as "Screen"', async () => {
    const { user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'pa');

    expect(rowIds('actions', 'command-palette-action-')).toEqual(['new-patient']);
    const goTo = group('go-to');
    expect(
      within(goTo!)
        .getAllByRole('option')
        .map((row) => row.textContent),
    ).toEqual(['PatientsScreen', 'PaymentsScreen']);
    // Two letters search nobody yet: the hint stays until the third.
    expect(screen.getByTestId('command-palette-hint')).toBeVisible();
    await user.type(search(), 't');
    expect(screen.queryByTestId('command-palette-hint')).toBeNull();
  });

  it('lists the platform rows once typing — settings, theme and sign out stay reachable', async () => {
    const { user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'log');

    expect(await screen.findByText('Log out')).toBeVisible();
  });

  it("shows the people the member can open, with the design's subs, the first active", async () => {
    const { user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'gal');

    const dharti = await screen.findByTestId(
      `command-palette-person-${DHARTI.id}`,
      undefined,
      { timeout: 3000 },
    );
    expect(within(group('people')!).getByText('People')).toBeVisible();
    // Each sub token isolated; the name and the sub read in their own direction.
    expect(dharti).toHaveTextContent(
      `Dharti Galani${fsi('#3508')} · •••• ${fsi('3212')}`,
    );
    expect(within(dharti).getByText('Dharti Galani')).toHaveAttribute('dir', 'auto');
    expect(
      within(dharti).getByText(`${fsi('#3508')} · •••• ${fsi('3212')}`),
    ).toHaveAttribute('dir', 'auto');
    // A lead's person by their contact number.
    expect(
      withoutBidiMarks(
        screen.getByTestId(`command-palette-person-${RAVI.id}`).textContent,
      ),
    ).toBe('Ravi GalaniC-1310 · •••• 4120');
    // Neither a patient file nor a lead: nothing to open.
    expect(screen.queryByTestId(`command-palette-person-${NEHA.id}`)).toBeNull();
    expect(activeRow()).toBe(dharti);
  });

  it('searches nothing below 3 letters — the hint stays', async () => {
    const { user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'ga');

    expect(screen.getByTestId('command-palette-hint')).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(group('people')).toBeNull();
  });

  it('says "No matches" once the search has answered with nothing', async () => {
    const { user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'zzqx');

    expect(
      await screen.findByText('No matches. Try a name, phone or C-number.', undefined, {
        timeout: 3000,
      }),
    ).toBeVisible();
  });
});

describe('people past the first eight (bug 170)', () => {
  const PRIYA_PATIENT_ROW = `command-palette-person-${PRIYA_ZAVERI.id}`;

  it.each(['therapist', 'pharmacist', 'accountant'] as const)(
    '%s — no Leads — asks for patients alone and finds Priya Zaveri',
    async (role) => {
      signIn(role);
      const { user } = await renderMenu();
      await user.type(search(), 'priya');

      expect(
        await screen.findByTestId(PRIYA_PATIENT_ROW, undefined, { timeout: 3000 }),
      ).toBeVisible();
      expect(peopleShown()).toEqual([PRIYA_ZAVERI.id]);
      // A role without Leads asks the server for patients only: it never gets a lead.
      expect(peopleAsked).toHaveBeenCalled();
      expect(peopleAsked.mock.calls.every(([people]) => people === 'patients')).toBe(
        true,
      );
    },
  );

  it('a doctor’s Write prescription finds the patient behind eight leads', async () => {
    signIn('doctor');
    const { user } = await renderMenu();
    await user.click(
      await screen.findByTestId('command-palette-action-write-prescription'),
    );
    await user.type(search(), 'priya');

    expect(
      await screen.findByTestId(
        `command-palette-prescribe-${PRIYA_ZAVERI.id}`,
        undefined,
        {
          timeout: 3000,
        },
      ),
    ).toBeVisible();
    expect(peopleAsked).toHaveBeenLastCalledWith('patients');
    expect(screen.queryByTestId('command-palette-more')).toBeNull();
  });

  it('the front desk gets leads and patients in one list, and is told there are more', async () => {
    signIn('front_desk');
    const { user } = await renderMenu();
    await user.type(search(), 'priya');

    await waitFor(() => expect(peopleShown()).toHaveLength(8), { timeout: 3000 });
    expect(peopleAsked).toHaveBeenLastCalledWith('everyone');
    const more = screen.getByTestId('command-palette-more');
    expect(more).toHaveTextContent('More matches — keep typing');
    // A line, not a row: ↑↓ and ↵ never land on it.
    expect(more).not.toHaveAttribute('role', 'option');
    expect(within(more).queryAllByRole('option')).toEqual([]);

    await user.clear(search());
    await user.type(search(), 'zaveri');
    await waitFor(() => expect(peopleShown()).toEqual([PRIYA_ZAVERI.id]), {
      timeout: 3000,
    });
    expect(screen.queryByTestId('command-palette-more')).toBeNull();
  });
});

describe('the "more" line and a kept answer (review of bugs 170 and 172)', () => {
  type Held = Map<string, () => void>;
  let held: Held;
  /** Hold every answer from now on until `release(query)`. */
  const holdAnswers = () => {
    held = new Map();
    answers.hold = (query) =>
      new Promise<void>((resolve) => {
        held.set(query, resolve);
      });
  };
  const release = async (query: string) => {
    await waitFor(() => expect(held.has(query)).toBe(true));
    await act(async () => held.get(query)?.());
  };
  const more = () => screen.queryByTestId('command-palette-more');
  const noMatches = () => screen.queryByTestId('command-palette-empty');
  /** Close the menu and open it again, as ⌘K twice would — the same query cache. */
  const reopen = async () => {
    act(() => useUIStore.setState({ commandPaletteOpen: false }));
    act(() => useUIStore.setState({ commandPaletteOpen: true }));
    await screen.findByTestId('command-palette-group-actions');
  };

  it('says "more matches" outside the listbox, in a polite live region screen readers hear', async () => {
    signIn('front_desk');
    const { user } = await renderMenu();
    await user.type(search(), 'priya');

    await waitFor(() => expect(more()).not.toBeNull(), { timeout: 3000 });
    const line = more() as HTMLElement;
    expect(line).toHaveTextContent('More matches — keep typing');
    expect(line.closest('[role="listbox"]')).toBeNull();
    expect(line.closest('[aria-live="polite"]')).not.toBeNull();
  });

  it('says it only for the answer to the words as typed, and never beside "No matches"', async () => {
    signIn('front_desk');
    const { user } = await renderMenu();
    await user.type(search(), 'priya');
    await waitFor(() => expect(more()).not.toBeNull(), { timeout: 3000 });

    holdAnswers();
    await user.type(search(), 'z');
    // "priya"'s eight stay up while "priyaz" is asked — but its "more" is not this answer's.
    await waitFor(() => expect(held.has('priyaz')).toBe(true), { timeout: 3000 });
    expect(peopleShown()).toHaveLength(8);
    expect(more()).toBeNull();

    await release('priyaz');
    await waitFor(() => expect(noMatches()).not.toBeNull());
    expect(more()).toBeNull();
  });

  it('says "more matches", not "No matches", when every person of the answer is dropped but more match', async () => {
    signIn('therapist');
    // An answer of people the therapist cannot open (a View-as preview), with more behind it.
    answers.override = { people: PRIYA_LEADS, hasMore: true };
    const { user } = await renderMenu();
    await user.type(search(), 'priya');

    await waitFor(() => expect(more()).not.toBeNull(), { timeout: 3000 });
    expect(more()).toHaveTextContent('More matches — keep typing');
    expect(peopleShown()).toEqual([]);
    expect(noMatches()).toBeNull();
  });

  it('a lead deleted since the last opening is shown while asked again, but ↵ waits and opens the fresh first', async () => {
    signIn('front_desk');
    const { router, user } = await renderMenu();
    await user.type(search(), 'priya');
    await waitFor(() => expect(peopleShown()[0]).toBe(PRIYA_LEADS[0]?.id), {
      timeout: 3000,
    });

    // A colleague deletes Priya Agarwal's lead; the menu opens again.
    answers.gone.add(PRIYA_LEADS[0]?.id ?? '');
    holdAnswers();
    await reopen();
    await user.type(search(), 'priya');
    await waitFor(() => expect(held.has('priya')).toBe(true), { timeout: 3000 });

    // The kept answer stays up — no blink, no "No matches" — but ↵ waits for the fresh one.
    expect(peopleShown()[0]).toBe(PRIYA_LEADS[0]?.id);
    expect(noMatches()).toBeNull();
    await user.keyboard('{Enter}');
    expect(useUIStore.getState().commandPaletteOpen).toBe(true);
    expect(router.state.location.pathname).toBe('/organization/acme/today');

    await release('priya');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/organization/acme/leads/${PRIYA_LEADS[1]?.openLeadId}`,
      ),
    );
  });

  it('a kept answer whose fresh request fails offers nobody: ↵ opens no lead deleted meanwhile', async () => {
    signIn('front_desk');
    const { router, user } = await renderMenu();
    await user.type(search(), 'priya');
    await waitFor(() => expect(peopleShown()[0]).toBe(PRIYA_LEADS[0]?.id), {
      timeout: 3000,
    });

    // A colleague deletes Priya Agarwal's lead; the menu opens again and the fresh request fails.
    answers.gone.add(PRIYA_LEADS[0]?.id ?? '');
    const failing = new Map<string, () => void>();
    answers.hold = (query) =>
      new Promise<void>((_resolve, reject) => {
        failing.set(query, () => reject(new Error('offline')));
      });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await reopen();
    await user.type(search(), 'priya');
    await waitFor(() => expect(failing.has('priya')).toBe(true), { timeout: 3000 });
    await act(async () => failing.get('priya')?.());

    await waitFor(() => expect(peopleShown()).toEqual([]));
    await user.keyboard('{Enter}');
    expect(router.state.location.pathname).toBe('/organization/acme/today');
    expect(useUIStore.getState().commandPaletteOpen).toBe(true);
  });

  it('a kept "nobody" is not said again while a colleague’s new person is asked for', async () => {
    const { user } = await renderMenu();
    await user.type(search(), 'rhea');
    await waitFor(() => expect(noMatches()).not.toBeNull(), { timeout: 3000 });

    const rhea = person('rhea', 'Rhea Shah', {
      contactNumber: 1900,
      patientId: 'pat_rhea000000000000000000',
      patientNumber: 3900,
    });
    answers.added = [rhea];
    holdAnswers();
    await reopen();
    await user.type(search(), 'rhea');
    await waitFor(() => expect(held.has('rhea')).toBe(true), { timeout: 3000 });
    expect(noMatches()).toBeNull();

    await release('rhea');
    await waitFor(() => expect(peopleShown()).toEqual([rhea.id]));
    expect(noMatches()).toBeNull();
  });
});

describe('View-as asks for the people the previewed role opens (review of bug 170)', () => {
  const LEADS_ALONE_ROLE = 'rol_leadsalone00000000000';

  /** Preview a role that views Leads but not Patients, as Users › Roles & access starts one. */
  function previewLeadsAlone(client: QueryClient) {
    const organizationId = useOrganizationStore.getState().organizationId;
    const key = orgQueryKeys.rolePermissions(organizationId, LEADS_ALONE_ROLE);
    client.setQueryDefaults(key, { staleTime: Number.POSITIVE_INFINITY });
    client.setQueryData(
      key,
      PRESET_CODES.counsellor.filter((code) => !code.startsWith('patient')),
    );
    useUIStore.setState({ previewRole: LEADS_ALONE_ROLE });
  }

  it('an owner previewing a role with Leads alone finds the lead behind eight patients', async () => {
    const { client, user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');
    act(() => previewLeadsAlone(client));
    await waitFor(() =>
      expect(screen.queryByTestId('command-palette-action-new-patient')).toBeNull(),
    );

    await user.type(search(), 'kiran');

    await waitFor(() => expect(peopleShown()).toEqual([KIRAN_ZALA.id]), {
      timeout: 3000,
    });
    expect(peopleAsked).toHaveBeenLastCalledWith('leads');
  });

  it('an owner previewing a role without Leads asks for patients alone', async () => {
    const { client, user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');
    act(() => previewPreset(client, 'therapist'));
    await waitFor(() =>
      expect(screen.queryByTestId('command-palette-action-new-lead')).toBeNull(),
    );

    await user.type(search(), 'priya');

    await waitFor(() => expect(peopleShown()).toEqual([PRIYA_ZAVERI.id]), {
      timeout: 3000,
    });
    expect(peopleAsked).toHaveBeenLastCalledWith('patients');
  });
});

describe('the command menu opens the routes (D24, D19 / D26; §7.3)', () => {
  it.each([
    ['new-lead', '/organization/acme/leads/create'],
    ['new-patient', '/organization/acme/patients/create'],
    ['open-tasks', '/organization/acme/tasks'],
  ])('%s → %s', async (action, pathname) => {
    const { router, user } = await renderMenu();

    await user.click(await screen.findByTestId(`command-palette-action-${action}`));

    await waitFor(() => expect(router.state.location.pathname).toBe(pathname));
    expect(router.state.location.search).toEqual({});
    expect(useUIStore.getState().commandPaletteOpen).toBe(false);
  });

  it.each([
    ['new-appointment', 'appointments/create?from=today'],
    ['new-receipt', 'payments/receive?from=today'],
  ])('%s → %s, over the page it was asked from (A-P1)', async (action, drawer) => {
    const { router, user } = await renderMenu();

    await user.click(await screen.findByTestId(`command-palette-action-${action}`));

    await waitFor(() =>
      expect(router.history.location.href).toBe(`/organization/acme/${drawer}`),
    );
    expect(router.state.location.pathname).toBe('/organization/acme/today');
    expect(router.state.location.search).toEqual({ [CROSS_ROOM_PARAM]: drawer });
    expect(useUIStore.getState().commandPaletteOpen).toBe(false);
  });

  it.each([
    ['desktop', 'open'],
    ['tablet', 'open'],
    ['phone', 'closed'],
  ] as const)(
    'opens a patient file on %s with Activity %s (H:4605)',
    async (viewport, activity) => {
      tier.current = viewport;
      const { router, user } = await renderMenu();
      await screen.findByTestId('command-palette-group-actions');

      await user.type(search(), 'dharti');
      await user.click(
        await screen.findByTestId(`command-palette-person-${DHARTI.id}`, undefined, {
          timeout: 3000,
        }),
      );

      await waitFor(() =>
        expect(router.state.location.pathname).toBe(
          `/organization/acme/patients/${DHARTI.patientId}`,
        ),
      );
      expect(router.state.location.search).toEqual({ activity });
    },
  );

  it('opens a person with only a lead on the lead’s drawer route', async () => {
    const { router, user } = await renderMenu('/organization/acme/patients');
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'ravi');
    await user.click(
      await screen.findByTestId(`command-palette-person-${RAVI.id}`, undefined, {
        timeout: 3000,
      }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/organization/acme/leads/${RAVI.openLeadId}`,
      ),
    );
  });

  it('jumps to a room from "Go to"', async () => {
    const { router, user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'pay');
    await user.click(screen.getByTestId('command-palette-go-to-payments'));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/organization/acme/payments'),
    );
  });
});

describe('the command menu keys (↑↓ wrap · ↵ opens · Esc closes)', () => {
  it('moves the active row, wraps at both ends and opens it on Enter', async () => {
    const { router, user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.keyboard('{ArrowDown}');
    expect(activeRow()).toHaveTextContent('New appointment');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(activeRow()).toHaveTextContent('Open tasks');
    await user.keyboard('{ArrowDown}');
    expect(activeRow()).toHaveTextContent('New lead');

    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/organization/acme/leads/create'),
    );
  });

  it('keeps the first row active when the search answers above the platform rows', async () => {
    // "pro" reaches the "Profile" settings row at once and Pronoti Sen a beat
    // later, above it: Enter opens the patient the design puts first, not
    // whatever cmdk had picked before the search answered.
    const { router, user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'pro');
    expect(await screen.findByText('Profile')).toBeVisible();
    const first = await screen.findByTestId(
      `command-palette-person-${PRONOTI.id}`,
      undefined,
      { timeout: 3000 },
    );
    await waitFor(() => expect(activeRow()).toBe(first));
    expect(screen.getAllByRole('option')[0]).toBe(first);

    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/organization/acme/patients/${PRONOTI.patientId}`,
      ),
    );
  });

  it('leaves a row the user moved to where it is when the rows update', async () => {
    const { user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.type(search(), 'pro');
    await screen.findByTestId(`command-palette-person-${PRONOTI.id}`, undefined, {
      timeout: 3000,
    });
    await user.keyboard('{ArrowDown}');
    const moved = activeRow();

    expect(moved).not.toBe(screen.getAllByRole('option')[0]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(activeRow()).toBe(moved);
  });

  it('closes on Esc', async () => {
    const { user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');

    await user.keyboard('{Escape}');

    expect(useUIStore.getState().commandPaletteOpen).toBe(false);
  });
});

describe('the command menu — accessibility', () => {
  it('has no violations with every group open', async () => {
    const { baseElement, user } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');
    await user.type(search(), 'gal');
    await screen.findByTestId('command-palette-group-people', undefined, {
      timeout: 3000,
    });

    expect(await axeForDialog(baseElement)).toHaveNoViolations();
  });
});

describe('"Write prescription" — the patient finder (feat-prescription-composer §6.1)', () => {
  const RX_CREATE = `/organization/acme/patients/${DHARTI.patientId}/prescriptions/create`;

  it('is found by "rx", keeps the menu open as a finder of patients, and opens the drawer', async () => {
    const { user, router } = await renderMenu();
    await screen.findByTestId('command-palette-group-actions');
    await user.type(search(), 'rx');
    expect(rowIds('actions', 'command-palette-action-')).toEqual(['write-prescription']);

    await user.keyboard('{Enter}');

    expect(await screen.findByTestId('command-palette-mode')).toHaveTextContent(
      'Write prescription',
    );
    expect(search()).toHaveValue('');
    expect(search()).toHaveAttribute(
      'placeholder',
      'Which patient? Type a name or phone',
    );
    expect(search()).toHaveFocus();
    expect(screen.getByTestId('command-palette-hint')).toHaveTextContent(
      'Type 3+ letters or 4+ digits to find a patient',
    );
    expect(group('actions')).toBeNull();

    // Patients only: Ravi has an open lead and no file, Neha neither.
    await user.type(search(), 'gal');
    await waitFor(() =>
      expect(rowIds('patients', 'command-palette-prescribe-')).toEqual([DHARTI.id]),
    );
    expect(screen.queryByText('Log out')).toBeNull();

    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(RX_CREATE));
    expect(useUIStore.getState().commandPaletteOpen).toBe(false);
  });

  it('offers the patient file under the menu first, and Backspace leaves the finder', async () => {
    const { user, router } = await renderMenu(
      `/organization/acme/patients/${DHARTI.patientId}`,
    );
    await user.click(
      await screen.findByTestId('command-palette-action-write-prescription'),
    );

    const here = await screen.findByTestId('command-palette-prescribe-this-patient');
    expect(
      within(group('this-patient') as HTMLElement).getByText('This patient'),
    ).toBeVisible();
    expect(withoutBidiMarks(here.textContent ?? '')).toBe(
      'Dharti Galani#3508 · •••• 3212',
    );
    expect(activeRow()).toBe(here);

    await user.keyboard('{Backspace}');
    expect(screen.queryByTestId('command-palette-mode')).toBeNull();
    expect(await screen.findByTestId('command-palette-group-actions')).toBeVisible();

    await user.click(screen.getByTestId('command-palette-action-write-prescription'));
    await user.click(await screen.findByTestId('command-palette-mode-leave'));
    expect(screen.queryByTestId('command-palette-mode')).toBeNull();

    await user.click(screen.getByTestId('command-palette-action-write-prescription'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(RX_CREATE));
  });

  it('has no axe violations in the finder', async () => {
    const { user, baseElement } = await renderMenu();
    await user.click(
      await screen.findByTestId('command-palette-action-write-prescription'),
    );
    await user.type(search(), 'gal');
    await screen.findByTestId(`command-palette-prescribe-${DHARTI.id}`);
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
  });
});

describe('↵ never opens a person of the search before (bug 17)', () => {
  const fileOf = (hit: CommandSearchPerson) =>
    `/organization/acme/patients/${hit.patientId}`;
  type Held = { release: () => void; fail: () => void };
  let held: Map<string, Held>;
  const release = async (query: string) => {
    await waitFor(() => expect(held.has(query)).toBe(true));
    await act(async () => held.get(query)?.release());
  };

  /** "meena" answered and on screen, Meena first; the test answers every search after it. */
  async function afterMeena(path?: string) {
    const view = await renderMenu(path);
    await screen.findByTestId('command-palette-group-actions');
    await view.user.type(search(), 'meena');
    await waitFor(() => expect(peopleShown()).toEqual([MEENA.id, MEENAKSHI.id]));
    held = new Map();
    answers.hold = (query) =>
      new Promise((resolve, reject) => {
        held.set(query, { release: resolve, fail: () => reject(new Error('offline')) });
      });
    return view;
  }
  const pathnameOf = (router: Awaited<ReturnType<typeof renderMenu>>['router']) =>
    router.state.location.pathname;
  const TODAY = '/organization/acme/today';

  it('waits for the answer to "meenakshi", then opens her file once', async () => {
    const { router, user } = await afterMeena();
    await user.keyboard('kshi{Enter}{Enter}');
    expect(useUIStore.getState().commandPaletteOpen).toBe(true);
    expect(peopleShown()).toEqual([MEENA.id, MEENAKSHI.id]);
    expect(screen.getByTestId('command-palette-searching')).toBeVisible();

    await release('meenakshi');
    await waitFor(() => expect(pathnameOf(router)).toBe(fileOf(MEENAKSHI)));
    expect(useUIStore.getState().commandPaletteOpen).toBe(false);
  });

  it('does the same for a pasted number, with nobody in view', async () => {
    const { router, user } = await afterMeena();
    await user.clear(search());
    await user.paste('9825011302');
    await user.keyboard('{Enter}');
    expect(pathnameOf(router)).toBe(TODAY);
    await release('9825011302');
    await waitFor(() => expect(pathnameOf(router)).toBe(fileOf(MEENAKSHI)));
  });

  it('opens nobody for an empty or a failed answer', async () => {
    const { router, user } = await afterMeena();
    await user.keyboard('x{Enter}');
    await release('meenax');
    expect(await screen.findByTestId('command-palette-empty')).toBeVisible();
    await user.keyboard('{Backspace}ksh{Enter}');
    await waitFor(() => expect(held.has('meenaksh')).toBe(true));
    await act(async () => held.get('meenaksh')?.fail());
    await waitFor(() =>
      expect(screen.queryByTestId('command-palette-searching')).toBeNull(),
    );
    expect(pathnameOf(router)).toBe(TODAY);
    expect(useUIStore.getState().commandPaletteOpen).toBe(true);
  });

  it('typing on needs a new ↵, whichever answer comes first', async () => {
    const { router, user } = await afterMeena();
    await user.keyboard('k{Enter}');
    await waitFor(() => expect(held.has('meenak')).toBe(true));
    await user.keyboard('shi');
    await release('meenakshi');
    await release('meenak');
    await waitFor(() => expect(peopleShown()).toEqual([MEENAKSHI.id]));
    expect(pathnameOf(router)).toBe(TODAY);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(pathnameOf(router)).toBe(fileOf(MEENAKSHI)));
  });

  it('a click on a person in view opens them', async () => {
    const { router, user } = await afterMeena();
    await user.keyboard('kshi{Enter}');
    await user.click(screen.getByTestId(`command-palette-person-${MEENA.id}`));
    await waitFor(() => expect(pathnameOf(router)).toBe(fileOf(MEENA)));
  });

  it('↓ then ↵ opens the person moved to', async () => {
    const { router, user } = await afterMeena();
    await user.keyboard('k{ArrowDown}{Enter}');
    await waitFor(() => expect(pathnameOf(router)).toBe(fileOf(MEENAKSHI)));
  });

  it('Esc closes the menu and drops the press', async () => {
    const { router, user } = await afterMeena();
    await user.keyboard('kshi');
    await waitFor(() => expect(held.has('meenakshi')).toBe(true));
    await user.keyboard('{Enter}{Escape}');
    await release('meenakshi');
    expect(useUIStore.getState().commandPaletteOpen).toBe(false);
    expect(pathnameOf(router)).toBe(TODAY);
  });

  it('runs a command that matches at once, though people are on their way', async () => {
    const { router, user } = await afterMeena();
    await user.clear(search());
    await user.type(search(), 'new lead{Enter}');
    await waitFor(() =>
      expect(pathnameOf(router)).toBe('/organization/acme/leads/create'),
    );
  });

  it('waits in the patient finder too', async () => {
    const { router, user } = await renderMenu();
    await user.click(
      await screen.findByTestId('command-palette-action-write-prescription'),
    );
    await user.type(search(), 'meena');
    await screen.findByTestId(`command-palette-prescribe-${MEENA.id}`);
    await user.keyboard('kshi{Enter}');
    expect(pathnameOf(router)).toBe(TODAY);
    await waitFor(() =>
      expect(pathnameOf(router)).toBe(`${fileOf(MEENAKSHI)}/prescriptions/create`),
    );
  });
});
