import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const {
  useNotificationsMock,
  useUnreadCountMock,
  markReadMutate,
  markAllMutate,
  navigateMock,
  useParamsMock,
} = vi.hoisted(() => ({
  useNotificationsMock: vi.fn(),
  useUnreadCountMock: vi.fn(),
  markReadMutate: vi.fn(),
  markAllMutate: vi.fn(),
  navigateMock: vi.fn(),
  useParamsMock: vi.fn(),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => navigateMock,
  useParams: useParamsMock,
}));
vi.mock('@/shared/hooks/useNotifications/index.ts', () => ({
  useNotifications: useNotificationsMock,
  useUnreadCount: useUnreadCountMock,
  useMarkNotificationRead: () => ({ mutate: markReadMutate, isPending: false }),
  useMarkAllNotificationsRead: () => ({ mutate: markAllMutate, isPending: false }),
}));

const { useDesktopNotificationsMock } = vi.hoisted(() => ({
  useDesktopNotificationsMock: vi.fn(),
}));
vi.mock('@/shared/hooks/useDesktopNotifications/index.ts', () => ({
  useDesktopNotifications: useDesktopNotificationsMock,
}));

import { NotificationCenter } from './NotificationCenter.tsx';

const ITEM = {
  id: 'ntf_x',
  category: 'member',
  title: 'New member joined',
  body: 'Ada Byron accepted your invitation.',
  isRead: false,
  href: null,
  createdAt: '2026-06-23T09:00:00.000Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  useParamsMock.mockReturnValue({ organizationSlug: 'acme' });
  useNotificationsMock.mockReturnValue({
    data: [ITEM],
    isLoading: false,
    isError: false,
  });
  useUnreadCountMock.mockReturnValue({ data: 3 });
});

const CLINIC_PAGE = '/organization/acme/patients/con_k3m9x2p7q4w8z1r5t6y0u';

/**
 * Open the bell on a single notice, inside a router (a row that opens a page is a router link),
 * and return its row. `onOpenChange` tells whether the bell closed.
 */
async function openNotice(notice: Partial<typeof ITEM> & { href: string | null }) {
  useNotificationsMock.mockReturnValue({
    data: [{ ...ITEM, ...notice }],
    isLoading: false,
    isError: false,
  });
  const onOpenChange = vi.fn();
  const user = userEvent.setup();
  const { router } = renderWithProviders(
    <NotificationCenter onOpenChange={onOpenChange} />,
  );
  await user.click(await screen.findByTestId('notification-bell'));
  const row = await screen.findByTestId('notification-ntf_x');
  return { row, router, user, onOpenChange };
}

describe('NotificationCenter — what a notice opens', () => {
  it('opens a page as a link: marks read, closes the bell, goes there', async () => {
    const { row, router, user, onOpenChange } = await openNotice({
      href: `${window.location.origin}${CLINIC_PAGE}?tab=files#settings/organization/members`,
    });
    // A real link: a new tab (Cmd/middle click) or a copied address works too.
    expect(row).toHaveAttribute(
      'href',
      `${CLINIC_PAGE}?tab=files#settings/organization/members`,
    );

    await user.click(row);

    expect(markReadMutate).toHaveBeenCalledWith('ntf_x', expect.anything());
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    await waitFor(() => expect(router.state.location.pathname).toBe(CLINIC_PAGE));
    expect(router.state.location.search).toEqual({ tab: 'files' });
    expect(router.state.location.hash).toBe('settings/organization/members');
  });

  it('opens Settings › Members over this page for an answered invitation', async () => {
    // The link clinozy-be stores for them: a path no route here has.
    const { row, user, onOpenChange } = await openNotice({ href: '/settings/members' });

    await user.click(row);

    expect(markReadMutate).toHaveBeenCalledWith('ntf_x', expect.anything());
    expect(navigateMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: '.', hash: 'settings/organization/members' }),
    );
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('opens a read notice’s page without marking it read again', async () => {
    const { row, router, user } = await openNotice({ isRead: true, href: '/tasks' });
    await user.click(row);
    expect(markReadMutate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/organization/acme/tasks'),
    );
  });

  it('leaves the bell open when a notice opens in a new tab (Cmd-click)', async () => {
    const { row, router, user, onOpenChange } = await openNotice({ href: '/tasks' });
    // The browser opens the tab; stop jsdom from trying to follow the link itself.
    const stopFollow = (event: Event) => event.preventDefault();
    window.addEventListener('click', stopFollow);
    try {
      await user.keyboard('{Meta>}');
      await user.click(row);
      await user.keyboard('{/Meta}');
    } finally {
      window.removeEventListener('click', stopFollow);
    }
    expect(markReadMutate).toHaveBeenCalledWith('ntf_x', expect.anything());
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(router.state.location.pathname).toBe('/');
  });

  it('marks a notice read when it opens in a new tab by a middle click', async () => {
    const { row, router, user, onOpenChange } = await openNotice({ href: '/tasks' });
    await user.pointer({ keys: '[MouseMiddle]', target: row });
    expect(markReadMutate).toHaveBeenCalledWith('ntf_x', expect.anything());
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(router.state.location.pathname).toBe('/');
  });

  it.each([
    ['without a link', null],
    ['linking to another website', 'https://elsewhere.test/promo'],
    ['linking to a script', 'javascript:alert(1)'],
  ])('only marks a notice read %s, and keeps the bell open', async (_case, href) => {
    const { row, user, onOpenChange } = await openNotice({ href });
    expect(row.tagName).toBe('BUTTON');
    await user.click(row);
    expect(markReadMutate).toHaveBeenCalledWith('ntf_x', expect.anything());
    expect(navigateMock).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe('NotificationCenter — a clicked desktop message (bug 42)', () => {
  /** Mounts the bell and clicks the message of a notice with this link. */
  function clickMessage(href: string | null) {
    const onOpenChange = vi.fn();
    render(<NotificationCenter onOpenChange={onOpenChange} />);
    const options = useDesktopNotificationsMock.mock.lastCall?.[0] as
      { onOpen: (item: unknown) => void } | undefined;
    act(() => options?.onOpen({ ...ITEM, href }));
    expect(markReadMutate).toHaveBeenCalledWith('ntf_x', expect.anything());
    return onOpenChange;
  }

  it('opens the page the notice links to', () => {
    clickMessage(`${CLINIC_PAGE}?tab=files`);
    expect(navigateMock).toHaveBeenCalledWith({
      to: CLINIC_PAGE,
      search: { tab: 'files' },
      hash: undefined,
    });
  });

  it('opens Settings on its panel', () => {
    clickMessage('/settings/members');
    expect(navigateMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: '.', hash: 'settings/organization/members' }),
    );
  });

  it('opens the inbox for a notice that links nowhere', async () => {
    const onOpenChange = clickMessage(null);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(await screen.findByTestId('notification-ntf_x')).toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe('NotificationCenter', () => {
  it('shows the bell with an unread badge', () => {
    render(<NotificationCenter />);
    expect(screen.getByTestId('notification-bell')).toBeInTheDocument();
    expect(screen.getByTestId('notification-badge')).toHaveTextContent('3');
  });

  it('hides the badge when there are no unread notifications', () => {
    useUnreadCountMock.mockReturnValue({ data: 0 });
    render(<NotificationCenter />);
    expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument();
  });

  it('opens a panel listing notifications', async () => {
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    expect(await screen.findByTestId('notifications-list')).toBeInTheDocument();
    expect(screen.getByText('New member joined')).toBeInTheDocument();
  });

  it('shows an empty state when the inbox is empty', async () => {
    useNotificationsMock.mockReturnValue({ data: [], isLoading: false, isError: false });
    useUnreadCountMock.mockReturnValue({ data: 0 });
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    expect(await screen.findByTestId('empty-state')).toBeInTheDocument();
    // An action that can never apply to an empty inbox is hidden, not disabled.
    expect(screen.queryByTestId('notification-mark-all')).not.toBeInTheDocument();
  });

  it('marks an unread item read on click', async () => {
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    await user.click(await screen.findByTestId('notification-ntf_x'));
    expect(markReadMutate).toHaveBeenCalledWith('ntf_x', expect.anything());
  });

  it('never sends two PATCHes when a row is double-clicked', async () => {
    // `markRead.isPending` is shared React state — it lands a render too late to
    // stop the second click, so the per-id ref is what holds.
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    const row = await screen.findByTestId('notification-ntf_x');

    act(() => {
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitFor(() => expect(markReadMutate).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(markReadMutate).toHaveBeenCalledTimes(1);
  });

  it('marks all read', async () => {
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    await user.click(await screen.findByTestId('notification-mark-all'));
    expect(markAllMutate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['member', 'lucide-user-plus'],
    ['billing', 'lucide-zap'],
    ['security', 'lucide-shield-check'],
    ['system', 'lucide-bell'],
  ])('marks a %s notification with its own icon', async (category, iconClass) => {
    useNotificationsMock.mockReturnValue({
      data: [{ ...ITEM, category }],
      isLoading: false,
      isError: false,
    });
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    const row = await screen.findByTestId('notification-ntf_x');
    expect(row.querySelector(`svg.${iconClass}`)).not.toBeNull();
  });

  it('draws a row as an All sections row: the category tone tile, the unread weight and dot', async () => {
    const user = userEvent.setup();
    useNotificationsMock.mockReturnValue({
      data: [ITEM, { ...ITEM, id: 'ntf_read', category: 'billing', isRead: true }],
      isLoading: false,
      isError: false,
    });
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    const unread = await screen.findByTestId('notification-ntf_x');
    // Team changes take the Users room's slate; billing the Payments room's peach.
    expect(unread.querySelector('.bg-tone-slate')).not.toBeNull();
    expect(within(unread).getByText('New member joined')).toHaveClass('font-semibold');
    expect(unread.querySelector('.bg-success')).not.toBeNull();
    const read = screen.getByTestId('notification-ntf_read');
    expect(read.querySelector('.bg-tone-peach')).not.toBeNull();
    expect(read.querySelector('.bg-success')).toBeNull();
  });

  it('draws the illustrated empty state in the popover', async () => {
    useNotificationsMock.mockReturnValue({ data: [], isLoading: false, isError: false });
    useUnreadCountMock.mockReturnValue({ data: 0 });
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    expect(await screen.findByTestId('empty-state-illustration')).toBeInTheDocument();
    expect(screen.getByTestId('notification-popover')).toHaveClass('rounded-xl');
  });

  it('shows placeholders while the inbox loads', async () => {
    useNotificationsMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
    });
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    expect((await screen.findByTestId('notifications-loading')).children).toHaveLength(3);
  });

  it('retries a failed inbox load in place', async () => {
    const refetch = vi.fn();
    useNotificationsMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    });
    const user = userEvent.setup();
    render(<NotificationCenter />);
    await user.click(screen.getByTestId('notification-bell'));
    await user.click(await screen.findByTestId('retry-button'));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
