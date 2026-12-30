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

/** One write to a role's codes: the whole set (`replace`), or the codes it gives and takes. */
interface RolePermissionWrite {
  replace?: readonly string[];
  add: readonly string[];
  remove: readonly string[];
  /** The answer of the request that carries it; none while it waits its turn. */
  answer?: Promise<string[]>;
}

/** The writes of one role still on their way, over the list the server gave last. */
interface RolePermissionQueue {
  roleId: string;
  confirmed: readonly string[] | undefined;
  pending: RolePermissionWrite[];
  /** Settles once every write made so far is answered. */
  last: Promise<unknown>;
  /** Lets the writes that wait for the one before them go on. */
  releases: Set<() => void>;
}

/** The codes with the writes laid over them. The matrix offers known codes only, so they stay known. */
const withWrites = <Code extends string>(
  codes: readonly Code[],
  writes: readonly RolePermissionWrite[],
) =>
  writes.reduce<Code[]>(
    (shown, { replace, add, remove }) => [
      ...new Set([
        ...((replace as readonly Code[] | undefined) ??
          shown.filter((code) => !remove.includes(code))),
        ...(add as readonly Code[]),
      ]),
    ],
    [...codes],
  );

/** One request for writes made one after the other: of two that decide one code, the later wins. */
function sendWrites(
  roleId: string,
  writes: readonly RolePermissionWrite[],
): Promise<string[]> {
  if (writes.some(({ replace }) => replace)) {
    return orgApi.replaceRolePermissions(roleId, withWrites([], writes));
  }
  const isGiven = new Map<string, boolean>();
  for (const { add, remove } of writes) {
    for (const code of remove) isGiven.set(code, false);
    for (const code of add) isGiven.set(code, true);
  }
  const codes = [...isGiven.keys()];
  return orgApi.changeRolePermissions(roleId, {
    add: codes.filter((code) => isGiven.get(code)),
    remove: codes.filter((code) => !isGiven.get(code)),
  });
}

/** Whether the outcome depends on which of the two is handled first. */
function isOrderKept(
  first: readonly RolePermissionWrite[],
  second: readonly RolePermissionWrite[],
): boolean {
  if ([...first, ...second].some(({ replace }) => replace)) return true;
  const decided = first.flatMap(({ add, remove }) => [...add, ...remove]);
  return second.some(({ add, remove }) =>
    [...add, ...remove].some((code) => decided.includes(code)),
  );
}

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

/** Every queue with a write on its way, for the end of the session or of the clinic. */
const openQueues = new Set<RolePermissionQueue>();

/**
 * Sends what still waits its turn as one request, beside the ones on their way — or right after
 * them where they decide a code it decides too. Refused, all of it goes back.
 */
function hurryQueue(queue: RolePermissionQueue): void {
  const waiting = queue.pending.filter(({ answer }) => answer === undefined);
  if (waiting.length === 0) return;
  const sent = queue.pending.filter(({ answer }) => answer !== undefined);
  const send = () => sendWrites(queue.roleId, waiting);
  const answer =
    sent.length > 0 && isOrderKept(sent, waiting)
      ? Promise.allSettled(sent.map((write) => write.answer)).then(send)
      : send();
  for (const write of waiting) write.answer = answer;
  for (const release of queue.releases) release();
}

unsentWork.hurry = () => {
  for (const queue of openQueues) hurryQueue(queue);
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
 * still waits its turn at once, as one request ({@link unsentWork}), and wait for the answers
 * ({@link guardUnsentWork}).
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
    const queue: RolePermissionQueue = queues.get(id) ?? {
      roleId: roleId ?? '',
      confirmed: queryClient.getQueryData<string[]>(queryKey),
      pending: [],
      last: Promise.resolve(),
      releases: new Set(),
    };
    queues.set(id, queue);
    openQueues.add(queue);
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
      openQueues.delete(queue);
      void queryClient.invalidateQueries({
        queryKey: orgQueryKeys.roles(orgId),
        // Another role's ticks still on their way: that role is read again when they are done.
        predicate: (query) => !queues.has(query.queryHash),
      });
    };
    const turn = new Promise<void>((resolve) => {
      const release = () => {
        queue.releases.delete(release);
        resolve();
      };
      queue.releases.add(release);
      void queue.last.then(release);
    });
    const sending = turn.then(async () => {
      try {
        // Sent already with the others that waited, or a request of its own.
        write.answer ??= sendWrites(queue.roleId, [write]);
        queue.confirmed = await write.answer;
        return [...queue.confirmed];
      } finally {
        settle();
      }
    });
    queue.last = Promise.allSettled([queue.last, sending]);
    guardUnsentWork(sending);
    return { run: () => sending, order: Symbol('role permissions') };
  };

  return {
    change: (change: orgApi.RolePermissionChange) => mutate(enqueue({ ...change })),
    replace: (codes: readonly string[]) =>
      mutateAsync(enqueue({ replace: codes, add: [], remove: [] })),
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
