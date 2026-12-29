import { hashKey, type QueryClient, useQueryClient } from '@tanstack/react-query';

import type { OrganizationPermission } from '@/core/rbac/policies.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import type { RoleCreateInput, RoleUpdateInput } from '@/shared/api/organization-api.ts';
import * as orgApi from '@/shared/api/organization-api.ts';
import type { RoleSummary } from '@/shared/api/organization-contracts.ts';
import {
  type OrgListKeyParams,
  orgQueryKeys,
} from '@/shared/api/organization-query-keys.ts';
import {
  useAppMutation,
  type WriteReportOptions,
} from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useCan } from '@/shared/hooks/useCan/index.ts';
import {
  type CursorListResult,
  useCursorList,
} from '@/shared/hooks/useCursorList/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { guardUnsentWork } from '@/shared/tenancy/guard-unsent-work.ts';
import { unsentWork } from '@/shared/tenancy/unsent-work.ts';

/** Server-side query params for the roles list (search + sort). */
export type RolesListParams = OrgListKeyParams;

/**
 * Roles of the active organization — windowed list query + create/update/delete
 * mutations. Server state only — never mirrored into Zustand (fe-file-structure.mdc).
 */
export function useRoles(params: RolesListParams = {}): CursorListResult<RoleSummary> {
  const orgId = useOrganizationStore((s) => s.organizationId);
  // `GET /tenancy/organization/roles` enforces `role:read`. The members panel calls this hook
  // from every member row regardless of whether it will render a role picker, so without this
  // guard the seeded **Viewer** role — which holds `organization:read` + `membership:read` and
  // nothing else — fired a guaranteed 403 every time it opened Settings → Members. The failure
  // was invisible in the UI (`notifyOnError: false`) but clinozy-be writes a permission-deny audit
  // row on every denial, so it was a request worth not making.
  const canReadRoles = useCan({ permission: 'role:read' });
  return useCursorList<RoleSummary>({
    queryKey: orgQueryKeys.rolesList(orgId, params),
    queryFn: (after) => orgApi.listRoles({ ...params, after }),
    // The roles panel renders a RetryError for exactly this failure.
    notifyOnError: false,
    // No active org (mid org-switch, or before context resolves) → skip the
    // request instead of firing a `Forbidden` against an empty org scope.
    enabled: Boolean(orgId) && canReadRoles,
  });
}

/**
 * A single role's permission codes. The roles list omits permissions, so the
 * edit form reads them here to pre-fill. Held until a `roleId` is provided.
 */
export function useRolePermissions(roleId: string | undefined) {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const queryClient = useQueryClient();
  const queryKey = orgQueryKeys.rolePermissions(orgId, roleId);
  return useAppQuery({
    queryKey,
    // A write still on its way stays on screen, whether or not this answer knows it yet.
    queryFn: async (): Promise<OrganizationPermission[]> => {
      const codes = await orgApi.getRolePermissions(roleId ?? '');
      return withWrites(
        codes,
        queuesOf(queryClient).get(hashKey(queryKey))?.pending ?? [],
      );
    },
    enabled: roleId !== undefined,
  });
}

/** Create a custom role in one call (codes, tone, "copy from"), then refresh the roles list. */
export function useCreateRole(options?: WriteReportOptions) {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: (input: RoleCreateInput, action) =>
      orgApi.createRole({ input, idempotencyKey: action.idempotencyKey }),
    invalidateKeys: [orgQueryKeys.roles(orgId)],
    successMessage: options?.suppressSuccessToast
      ? undefined
      : (role) =>
          i18n.t(ERRORS_KEYS.frontend.hooks.roles.createSuccess, {
            ns: ERRORS_NS,
            name: role.name,
          }),
    notifyOnError: options?.notifyOnError ?? true,
  });
}

/**
 * Edit a role — its name, description and tone, and its whole code set when given. The row is
 * patched in every cached page at once; the role's codes and the roles list refresh after.
 */
export function useUpdateRole(options?: WriteReportOptions) {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: (input: RoleUpdateInput, action) =>
      orgApi.updateRole({ input, idempotencyKey: action.idempotencyKey }),
    invalidateKeys: [orgQueryKeys.roles(orgId)],
    optimisticInfinite: {
      queryKey: orgQueryKeys.roles(orgId),
      update: (rows: RoleSummary[], input) =>
        rows.map((role) => (role.id === input.id ? withRoleChange(role, input) : role)),
    },
    successMessage: options?.suppressSuccessToast
      ? undefined
      : (role) =>
          i18n.t(ERRORS_KEYS.frontend.hooks.roles.updateSuccess, {
            ns: ERRORS_NS,
            name: role.name,
          }),
    notifyOnError: options?.notifyOnError ?? true,
  });
}

/** One write to a role's codes: what it does to the list on screen, and the request. */
interface RolePermissionWrite {
  /** The matrix and the catalog offer known codes only, so a list of known codes stays one. */
  apply: <Code extends string>(codes: readonly Code[]) => Code[];
  /** Whether this write decides `code`, whatever the ones before it did. */
  decides: (code: string) => boolean;
  /**
   * The request; `null` when there is nothing left to ask for.
   *
   * @param later - The writes made after this one that go out beside it, in any order: what they
   *   decide is theirs. None while the writes go one after the other.
   */
  send: (later: readonly RolePermissionWrite[]) => Promise<string[]> | null;
}

/** The writes of one role still on their way, over the list the server gave last. */
interface RolePermissionQueue {
  confirmed: readonly string[] | undefined;
  pending: RolePermissionWrite[];
  last: Promise<unknown>;
}

const withWrites = <Code extends string>(
  codes: readonly Code[],
  writes: readonly RolePermissionWrite[],
) => writes.reduce<Code[]>((shown, write) => write.apply(shown), [...codes]);

/**
 * The queues of the roles with a write on its way, by the hash of the role's query key. Kept with
 * the cache, not with a screen: a tick made after leaving Roles & access and coming back still
 * waits for the ones made before.
 */
const queuesByClient = new WeakMap<QueryClient, Map<string, RolePermissionQueue>>();

function queuesOf(client: QueryClient): Map<string, RolePermissionQueue> {
  const known = queuesByClient.get(client);
  if (known) return known;
  const queues = new Map<string, RolePermissionQueue>();
  queuesByClient.set(client, queues);
  return queues;
}

/** Releases of the writes that wait for the one before them. */
const waiting = new Set<() => void>();

/** Waits for the write before, or until {@link unsentWork}`.hurry` lets every write go at once. */
async function waitForTurn(before: Promise<unknown>): Promise<{ isHurried: boolean }> {
  let release: () => void = () => undefined;
  const hurried = new Promise<{ isHurried: boolean }>((resolve) => {
    release = () => resolve({ isHurried: true });
  });
  waiting.add(release);
  const turn = await Promise.race([before.then(() => ({ isHurried: false })), hurried]);
  waiting.delete(release);
  return turn;
}

unsentWork.hurry = () => {
  for (const release of waiting) release();
};

/**
 * Writes to one role's codes — Roles & access' boxes and switches (`change`, the codes that
 * change) and "Copy access from" (`replace`, the whole set).
 *
 * @remarks
 * A role's writes go out one after the other, in the order they were made, so ticking a box on, off
 * and on again ends on. The screen shows the server's last list with the writes still on their way
 * laid over it: a colleague's change appears with the next answer, and a refused write goes back
 * alone, whatever was ticked after it. The roles are read again once nothing is on its way. They
 * belong to the clinic and the session they were made in: a clinic switch and a sign-out send what
 * still waits its turn at once, and wait for the answers ({@link guardUnsentWork}).
 */
export function useRolePermissionWrites(roleId: string | undefined) {
  const orgId = useOrganizationStore((s) => s.organizationId);
  const queryClient = useQueryClient();
  const { mutate, mutateAsync } = useAppMutation({
    // `order` tells two equal ticks apart: the second is a write of its own, never the first's.
    mutationFn: ({ run }: { run: () => Promise<string[]>; order: symbol }) => run(),
  });

  const enqueue = (write: RolePermissionWrite) => {
    const queues = queuesOf(queryClient);
    const queryKey = orgQueryKeys.rolePermissions(orgId, roleId);
    const id = hashKey(queryKey);
    const queue = queues.get(id) ?? {
      confirmed: queryClient.getQueryData<string[]>(queryKey),
      pending: [],
      last: Promise.resolve(),
    };
    queues.set(id, queue);
    queue.pending.push(write);
    const show = () => {
      const { confirmed, pending } = queue;
      queryClient.setQueryData(queryKey, confirmed && withWrites(confirmed, pending));
    };
    // A read still out would put the list before this write back on screen.
    void queryClient.cancelQueries({ queryKey });
    show();
    const settle = () => {
      queue.pending = queue.pending.filter((each) => each !== write);
      show();
      if (queue.pending.length > 0) return;
      queues.delete(id);
      void queryClient.invalidateQueries({
        queryKey: orgQueryKeys.roles(orgId),
        // Another role's ticks still on their way: that role is read again when they are done.
        predicate: (query) => !queues.has(query.queryHash),
      });
    };
    const sending = waitForTurn(queue.last).then(async ({ isHurried }) => {
      try {
        const later = isHurried
          ? queue.pending.slice(queue.pending.indexOf(write) + 1)
          : [];
        queue.confirmed = (await write.send(later)) ?? queue.confirmed;
        return [...(queue.confirmed ?? [])];
      } finally {
        settle();
      }
    });
    queue.last = sending.catch(() => undefined);
    guardUnsentWork(sending);
    return { run: () => sending, order: Symbol('role permissions') };
  };

  return {
    change: (change: orgApi.RolePermissionChange) => {
      mutate(
        enqueue({
          apply: <Code extends string>(codes: readonly Code[]) => [
            ...new Set([
              ...codes.filter((code) => !change.remove.includes(code)),
              ...(change.add as readonly Code[]),
            ]),
          ],
          decides: (code) => change.add.includes(code) || change.remove.includes(code),
          send: (later) => {
            const isOurs = (code: string) => !later.some((write) => write.decides(code));
            const add = change.add.filter(isOurs);
            const remove = change.remove.filter(isOurs);
            if (add.length + remove.length === 0) return null;
            return orgApi.changeRolePermissions(roleId ?? '', { add, remove });
          },
        }),
      );
    },
    replace: (codes: readonly string[]) =>
      mutateAsync(
        enqueue({
          apply: <Code extends string>() => [...codes] as Code[],
          decides: () => true,
          send: (later) =>
            orgApi.replaceRolePermissions(roleId ?? '', withWrites(codes, later)),
        }),
      ),
  };
}

/** A role with an edit applied — the optimistic row. */
export function withRoleChange(role: RoleSummary, input: RoleUpdateInput): RoleSummary {
  return {
    ...role,
    name: input.name ?? role.name,
    description: input.description ?? role.description,
    tone: input.tone ?? role.tone,
  };
}
