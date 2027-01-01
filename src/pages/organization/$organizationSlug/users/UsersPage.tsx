import { Outlet, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  organizationUserCreate,
  organizationUserEdit,
} from '@/lib/routes/users-builders.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import {
  compareTeamMembers,
  teamMemberMatchesFilters,
  teamMemberMatchesSearch,
} from '@/shared/api/app/users-api.ts';
import type { TeamMember, TeamSortKey } from '@/shared/api/app/users-contracts.ts';
import { openBranchPicks } from '@/shared/app/app-branch.ts';
import { formatAppPhone } from '@/shared/app/app-phone.ts';
import { DataTable, exportTableCsv } from '@/shared/components/DataTable/index.ts';
import type { DataTableBulkAction } from '@/shared/components/DataTableBulkBar/index.ts';
import { DataTableColumnChooser } from '@/shared/components/DataTableColumnChooser/index.ts';
import type { DataTableRowAction } from '@/shared/components/DataTableRowActions/index.ts';
import { EmptyState } from '@/shared/components/EmptyState/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import {
  type RoomFilterCopy,
  type RoomFilterFields,
  useRoomFilters,
} from '@/shared/components/RoomToolbar/index.ts';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useDataTableUrlState } from '@/shared/hooks/useDataTableUrlState/index.ts';
import { useListLoadError } from '@/shared/hooks/useListLoadError/index.ts';
import {
  type RoleDirectory,
  useRoleDirectory,
} from '@/shared/hooks/useRoleDirectory/index.ts';
import { type TeamResult, useTeam } from '@/shared/hooks/useTeam/index.ts';
import { FileIcon, LogOut, PenLine, Trash, UserCog } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  UserDeleteConfirm,
  type UserDeleteTarget,
} from './components/UserDeleteConfirm/index.ts';
import { UserDrawer, type UserDrawerAccess } from './components/UserDrawer/index.ts';
import { UserLeaveConfirm } from './components/UserLeaveConfirm/index.ts';
import { type RoleReach, useRoleReach } from './hooks/useRoleReach/index.ts';
import { useTeamTable } from './hooks/useTeamTable/index.ts';
import { useUsersDialogRoute } from './hooks/useUsersDialogRoute/index.ts';
import { RolesAccess } from './shared/components/RolesAccess/index.ts';
import { UsersToolbar } from './shared/components/UsersToolbar/index.ts';
import { TEAM_TABLE_ID, USERS_KEYS, USERS_NS } from './users.constants.ts';
import { validateUserEditSearch } from './users.dialog-search.ts';
import {
  TEAM_STATUS_VALUES,
  type TeamSortColumn,
  type UsersSearch,
  validateUsersSearch,
} from './users.search.ts';

/** The exported file's name. */
const EXPORT_FILE_NAME = 'users.csv';

/** The Team's sort columns as the in-place comparator names them. */
const SORT_KEY: Readonly<Record<TeamSortColumn, TeamSortKey>> = {
  seq: 'seq',
  name: 'name',
  email: 'email',
  role: 'role',
  commission: 'commission',
  status: 'status',
  updatedAt: 'updatedAt',
};

/**
 * The Team's Filters (`users.md:204`): Roles — one pick, "All" by default —
 * Branches (only with two or more open), Status, Created. Built from the
 * roles and branches the clinic has, so a pick always names one.
 */
function teamFilterFields(
  roles: RoleDirectory,
  branches: readonly BranchOption[],
  multiBranch: boolean,
): RoomFilterFields {
  return {
    role: { kind: 'options', values: roles.roles.map((role) => role.id), single: true },
    ...(multiBranch
      ? { branch: { kind: 'options', values: branches.map((branch) => branch.id) } }
      : {}),
    status: { kind: 'options', values: TEAM_STATUS_VALUES },
    created: { kind: 'date', presets: 'created' },
  };
}

/** The copy of the Team's options filters, each value in its tone. */
function useTeamFilterCopy(
  roles: RoleDirectory,
  branches: readonly BranchOption[],
): Readonly<Record<string, RoomFilterCopy>> {
  const { t } = useTranslation(USERS_NS);
  return {
    role: {
      label: t(USERS_KEYS.filters.roles),
      anyLabel: t(USERS_KEYS.filters.all),
      options: Object.fromEntries(
        roles.options.map((role) => [role.id, { label: role.label, tone: role.tone }]),
      ),
    },
    branch: {
      label: t(USERS_KEYS.filters.branches),
      options: Object.fromEntries(
        branches.map((branch) => [branch.id, { label: branch.name, tone: branch.tone }]),
      ),
    },
    status: {
      label: t(USERS_KEYS.filters.status),
      options: {
        active: { label: t(USERS_KEYS.status.active), tone: 'sage' },
        inactive: { label: t(USERS_KEYS.status.inactive), tone: 'stone' },
      },
    },
  };
}

/**
 * The Team as the URL asks for it: searched, filtered, then sorted in place — or why it could
 * not be read, with nothing of it to show.
 */
function useTeamRows(
  team: TeamResult,
  search: UsersSearch,
  roles: RoleDirectory,
  openBranches: readonly BranchOption[],
): { rows: TeamMember[]; failure: LoadFailure | null; loading: boolean } {
  const { rows: members, failure } = useListLoadError(
    { ...team, rows: team.members },
    TEAM_TABLE_ID,
  );
  const rows = useMemo(() => {
    const today = appToday();
    const filtered = members.filter(
      (member) =>
        teamMemberMatchesSearch(member, search.q ?? '') &&
        teamMemberMatchesFilters(
          member,
          {
            role: search.role,
            branch: openBranchPicks(
              openBranches.map((branch) => branch.id),
              search.branch,
            ),
            status: search.status,
            created: search.created,
          },
          today,
        ),
    );
    if (!search.sort) return filtered;
    const [column, order] = search.sort.split(':') as [TeamSortColumn, 'asc' | 'desc'];
    return [...filtered].sort(compareTeamMembers(SORT_KEY[column], order, roles.label));
  }, [members, search, roles.label, openBranches]);
  const loading = team.isPending && !failure && team.members.length === 0;
  return { rows, failure, loading };
}

/**
 * What the table shows when nothing matches — the filtered empty state, or
 * "No user matches" (the Team itself can't be empty: you are on it; KICKOFF
 * §6.12 States). While the Team loads the table draws its own placeholder rows
 * (its `loading`).
 */
function TeamEmpty({
  failure,
  filtered,
  onClearFilters,
}: {
  /** The Team could not be read. */
  failure: LoadFailure | null;
  filtered: boolean;
  onClearFilters: () => void;
}) {
  const { t } = useTranslation(USERS_NS);
  if (failure) return <RetryError {...failure} />;
  if (filtered) return <EmptyState tone="lav" onClearFilters={onClearFilters} />;
  return (
    <EmptyState
      tone="lav"
      icon={<UserCog />}
      title={t(USERS_KEYS.empty.title)}
      description={t(USERS_KEYS.empty.description)}
    />
  );
}

/** The role ids whose codes the Team's role ordering needs: every role on offer and every member's. */
function reachRoleIds(roles: RoleDirectory, members: readonly TeamMember[]): string[] {
  return [
    ...roles.roles.map((role) => role.id),
    ...members.filter((member) => !member.isOwner).flatMap((member) => member.roleIds),
  ];
}

/**
 * Who may do what on the Team (research-users §7): the `membership:*` codes in force — the
 * member's own, or the previewed role's.
 */
function useTeamAccess() {
  const access = useAppAccess();
  const can = (action: 'view' | 'create' | 'edit' | 'delete') =>
    access.isResolved && access.can('users', action);
  return {
    isResolved: access.isResolved,
    // An invite gives roles: the picker needs `role:read` beside `membership:create` (team only).
    canInvite: can('create') && access.canCode('role:read'),
    canEdit: can('edit'),
    canDelete: can('delete'),
    /** Resend an invitation (`membership:update`) — an expired one too. */
    canResend: can('edit'),
    /**
     * "Leave clinic" on your own row and drawer — Settings' self-removal,
     * relocated (D17). Self-service, so no code gates it; never the owner, whom
     * clinozy-be makes transfer ownership first.
     */
    canLeave: (member: TeamMember) => member.isSelf && !member.isOwner,
    // The client's CSV of the loaded rows: whoever reads the Team (no `membership:export`).
    canExport: can('view'),
  };
}

/**
 * The codes held against clinozy-be's role ordering (`reach`): a person is edited or deleted
 * only by someone holding every code of their roles, and a role is given only by someone holding
 * every code it grants. The owner's row is never someone else's to change.
 */
function teamGates(access: ReturnType<typeof useTeamAccess>, reach: RoleReach) {
  return {
    ...access,
    /**
     * The codes and the role ordering are known: a drawer waits for both — an edit never flashes
     * view only, a New user never offers a role it then takes back.
     */
    drawerResolved: access.isResolved && reach.resolved,
    /** Edit a member: `membership:update`, and the member known to be within reach. */
    canEditMember: (member: TeamMember) =>
      access.canEdit && reach.canManageMember(member) === true,
    canGiveRole: reach.canGiveRole,
    /**
     * Delete on a row — never your own or the owner's, nor anyone known to be beyond your reach
     * (one not known yet is checked on the click, {@link RoleReach.confirmManage}). Removing a
     * joined member and cancelling an invited one's invitation are both `membership:delete`.
     */
    canDeleteMember: (member: TeamMember) =>
      !(member.isSelf || member.isOwner) &&
      access.canDelete &&
      reach.canManageMember(member) !== false,
    confirmManage: reach.confirmManage,
  };
}

/**
 * The Edit user drawer's access for `member` (none while the Team loads): someone beyond the
 * viewer's reach — or the owner, for anyone else — opens view only, with no Delete.
 */
function editDrawerAccess(
  gates: ReturnType<typeof teamGates>,
  member: TeamMember | undefined,
): UserDrawerAccess {
  return {
    resolved: gates.drawerResolved,
    canWrite: member !== undefined && gates.canEditMember(member),
    canDelete: member !== undefined && gates.canDeleteMember(member),
    canLeave: member !== undefined && gates.canLeave(member),
    canResend: gates.canResend,
    canGiveRole: gates.canGiveRole,
  };
}

/**
 * Users › Team (KICKOFF §6.12; `users.md`): the room toolbar — the tabs,
 * search "Name, email, mobile or #ID", Filters (Roles · Branches · Status ·
 * Created), Columns and "New user" (a floating pill on a phone) — over the
 * shared table: clinozy-be's memberships (research-users §2),
 * searched, filtered and sorted in place, folded on a tablet, rows with the
 * Roles pills as the key column on a phone. Its dialog routes render nothing:
 * this page reads the URL and opens the user drawer — New user (an
 * invitation) or the member's; a member opened from a role page
 * (`?from=roles`) keeps Roles & access behind the drawer instead (H:5188). A
 * Team that cannot be read says why inside the table — and inside a member's
 * drawer — with "Try again".
 */
export function UsersPage() {
  const { t } = useTranslation(USERS_NS);
  const navigate = useNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const rawSearch = useSearch({ strict: false });
  const search = validateUsersSearch(rawSearch);
  const { from } = validateUserEditSearch(rawSearch);
  const { patchSearch } = useDataTableUrlState(true);
  const team = useTeam();
  const { openBranches, isMultiBranch } = useBranches();
  const roles = useRoleDirectory();
  const teamAccess = useTeamAccess();
  const filterFields = teamFilterFields(roles, openBranches, isMultiBranch);
  const filters = useRoomFilters(filterFields);
  const filterCopy = useTeamFilterCopy(roles, openBranches);
  const { rows, failure, loading } = useTeamRows(team, search, roles, openBranches);
  const [deleting, setDeleting] = useState<UserDeleteTarget | null>(null);
  const [leaving, setLeaving] = useState<TeamMember | null>(null);
  const { dialog, close } = useUsersDialogRoute(team, {
    canInvite: teamAccess.canInvite,
    accessResolved: teamAccess.isResolved,
    from,
    role: search.role,
  });
  const editing = dialog.kind === 'edit' ? dialog : undefined;
  const reachRoles = useMemo(
    () => reachRoleIds(roles, team.members),
    [roles, team.members],
  );
  const access = teamGates(teamAccess, useRoleReach(reachRoles, editing?.member ?? null));

  const openEdit = (member: TeamMember) =>
    void navigate({
      ...organizationUserEdit(organizationSlug, member.membershipId),
      search: true,
    });
  const openCreate = () =>
    void navigate({ ...organizationUserCreate(organizationSlug), search: true });

  const table = useTeamTable({
    rows: loading ? [] : rows,
    sort: search.sort,
    onSortChange: (sort) => patchSearch({ sort }),
    roles,
    branches: openBranches,
    multiBranch: isMultiBranch,
  });

  /** Delete offered before the member's codes were read: read them, then confirm or say why not. */
  const deleteIfWithinReach = async (member: TeamMember) => {
    try {
      if (await access.confirmManage(member)) setDeleting({ member });
      else notify.info(t(USERS_KEYS.deleteUser.beyond, { name: member.name }));
    } catch (error) {
      notifyError(error);
    }
  };

  const rowActions = (member: TeamMember): DataTableRowAction[] => {
    const actions: DataTableRowAction[] = [
      {
        id: 'edit',
        label: t(USERS_KEYS.rowActions.edit),
        icon: PenLine,
        onSelect: () => openEdit(member),
      },
    ];
    // No Delete on your own row or the owner's (`OrganizationMembersPanel`, §7.3).
    if (access.canDeleteMember(member)) {
      actions.push({
        id: 'delete',
        label: t(USERS_KEYS.rowActions.delete),
        icon: Trash,
        destructive: true,
        onSelect: () => void deleteIfWithinReach(member),
      });
    }
    if (access.canLeave(member)) {
      actions.push({
        id: 'leave',
        label: t(USERS_KEYS.rowActions.leave),
        icon: LogOut,
        destructive: true,
        onSelect: () => setLeaving(member),
      });
    }
    return actions;
  };

  const bulkActions: DataTableBulkAction<TeamMember>[] = access.canExport
    ? [
        {
          id: 'export',
          label: t(USERS_KEYS.bulk.export),
          icon: FileIcon,
          onSelect: (selected) => {
            exportTableCsv({
              table,
              rows: selected,
              fileName: EXPORT_FILE_NAME,
              cell: (columnId, member) => {
                if (columnId !== 'name') return undefined;
                return member.phone
                  ? `${member.name} · ${formatAppPhone(member.phone)}`
                  : member.name;
              },
            });
            notify.success(t(USERS_KEYS.bulk.exported, { count: selected.length }));
          },
        },
      ]
    : [];

  return (
    <section data-testid="users-page" className="bg-canvas flex min-h-0 flex-1 flex-col">
      {from === 'roles' ? (
        <RolesAccess selected={search.role} />
      ) : (
        <>
          <UsersToolbar
            tab="team"
            search
            filters={{ fields: filterFields, copy: filterCopy }}
            columns={<DataTableColumnChooser table={table} tableId={TEAM_TABLE_ID} />}
            primary={
              access.canInvite
                ? {
                    id: 'new-user',
                    label: t(USERS_KEYS.primary.newUser),
                    onSelect: openCreate,
                  }
                : undefined
            }
          />
          <DataTable
            table={table}
            tableId={TEAM_TABLE_ID}
            label={t(USERS_KEYS.tabs.team)}
            recordsLabel={t(USERS_KEYS.table.records)}
            fold
            selectable
            minWidth={isMultiBranch ? 1340 : 1210}
            onRowClick={(row) => openEdit(row.original)}
            getRowTone={(row) => row.original.tone}
            rowActions={(row) => rowActions(row.original)}
            bulkActions={bulkActions}
            loading={loading}
            empty={
              <TeamEmpty
                failure={failure}
                filtered={filters.count > 0}
                onClearFilters={() => filters.apply({})}
              />
            }
            className="m-(--room-card-margin) flex-1"
          />
        </>
      )}
      {/* Row and drawer alike: the 10s Undo outlives the drawer (L-64). */}
      <UserDeleteConfirm
        target={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          if (dialog.kind === 'edit') close();
        }}
      />
      <UserLeaveConfirm
        member={leaving}
        onClose={() => setLeaving(null)}
        onScheduled={() => {
          setLeaving(null);
          if (dialog.kind === 'edit') close();
        }}
      />
      <UserDrawer
        mode="create"
        open={dialog.kind === 'create'}
        access={{
          resolved: access.drawerResolved,
          canWrite: access.canInvite,
          canDelete: false,
          canLeave: false,
          canResend: false,
          canGiveRole: access.canGiveRole,
        }}
        onClose={close}
        // The list stays; the new member shows at the top as "Invited" (D28).
        onCreated={close}
      />
      <UserDrawer
        mode="edit"
        open={dialog.kind === 'edit'}
        member={editing?.member}
        failure={editing?.failure}
        access={editDrawerAccess(access, editing?.member)}
        onClose={close}
        onSaved={close}
        onDelete={setDeleting}
        onLeave={setLeaving}
      />
      <Outlet />
    </section>
  );
}
