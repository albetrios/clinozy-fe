import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { organizationLead } from '@/lib/routes/leads-builders.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import type { DeleteReason, LeadStatus } from '@/shared/api/app/app-schema.ts';
import { contactQueryKeys } from '@/shared/api/app/contacts-api.ts';
import {
  addLeadInvolved,
  claimLead,
  countOpenLeadTasks,
  countUnrepliedLeads,
  createLead,
  deleteLead,
  fetchLead,
  type LeadPersonInput,
  leadQueryKeys,
  listLeads,
  releaseLead,
  removeLeadInvolved,
  restoreLead,
  updateLead,
} from '@/shared/api/app/leads-api.ts';
import type {
  LeadChange,
  LeadFields,
  LeadListParams,
  LeadRecord,
} from '@/shared/api/app/leads-contracts.ts';
import { messageQueryKeys } from '@/shared/api/app/messages-api.ts';
import { taskQueryKeys } from '@/shared/api/app/tasks-api.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { apiErrorDetails, apiErrorReason } from '@/shared/errors/HttpError.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { leadClaimRefusal } from '@/shared/errors/map-frontend-error.ts';
import { useAppClock } from '@/shared/hooks/useAppClock/index.ts';
import {
  type RefusalNotice,
  useAppMutation,
} from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import type { CrudMutationOptions } from '@/shared/hooks/useCreate/index.ts';
import {
  type CursorListResult,
  useCursorList,
} from '@/shared/hooks/useCursorList/index.ts';
import { useListLoadError } from '@/shared/hooks/useListLoadError/index.ts';
import { notify } from '@/shared/notify/index.ts';
import {
  useOrganizationId,
  useOrganizationStore,
} from '@/shared/store/useOrganizationStore/index.ts';

import { LEAD_TOASTS_KEYS, LEAD_TOASTS_NS } from './leads-toasts.constants.ts';

/** A toast in the Leads room's vocabulary. */
function leadToast(key: string, values: Record<string, string> = {}): string {
  return i18n.t(key, { ns: LEAD_TOASTS_NS, ...values });
}

/** What a lead write changes: the leads, their tasks (a follow-up), the person's activity. */
const LEAD_WRITE_KEYS = [leadQueryKeys.all, taskQueryKeys.all, messageQueryKeys.all];

/**
 * What a write that can open or close a lead (its status, its branch) changes besides: the
 * people — the searches that name a person's open lead and whom the member can open, ⌘K's among
 * them (bug 172). An assignment or an involved change leaves who can be opened as it was, so it
 * does not ask every contact search again.
 */
const LEAD_STATUS_WRITE_KEYS = [...LEAD_WRITE_KEYS, contactQueryKeys.all];

// ── Reads ──

/** The Leads list as the room shows it. */
export interface LeadList extends Omit<CursorListResult<LeadRecord>, 'rows'> {
  /** The leads on screen — the last copy while a read fails with nothing of its own. */
  rows: readonly LeadRecord[];
  /** The read failed with nothing to show: the reason and "Try again" stand in the list's place. */
  failure: LoadFailure | null;
}

/**
 * The pipeline, 50 rows a page (`GET /app/leads`) — the Leads list's infinite scroll, for the
 * URL's params; while new ones load the previous rows stay on screen. A failed read keeps the
 * last rows and says so; with none, `failure` says why in the list's place (`useListLoadError`).
 */
export function useLeadList(
  params: LeadListParams,
  options: {
    /** Read only once the params are known — Mine and Unreplied wait for the viewer. */
    enabled?: boolean;
  } = {},
): LeadList {
  const organizationId = useOrganizationId();
  const list = useCursorList<LeadRecord>({
    queryKey: leadQueryKeys.list(organizationId, params),
    queryFn: async (after) => {
      const page = await listLeads(params, after);
      return { rows: page.rows, next: page.next, hasMore: page.next !== null };
    },
    notifyOnError: false,
    enabled: (options.enabled ?? true) && organizationId !== null,
  });
  const { rows, failure } = useListLoadError(list, 'leads');
  return { ...list, rows, failure };
}

/**
 * A lead's open tasks — the drawer's Info count; idle without an id, and while `enabled` is false
 * (a member without `task:read` would get a 403).
 */
export function useOpenLeadTasks(id: string | undefined, { enabled = true } = {}) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: leadQueryKeys.openTasks(organizationId, id ?? ''),
    queryFn: () => countOpenLeadTasks(id ?? ''),
    enabled: id !== undefined && enabled,
  });
}

/**
 * One lead by id; idle while there is no id. A deleted or unknown id fails with a 404 — and so does
 * a lead of a branch the member does not work in. `notifyOnError: false` for a host that shows the
 * failure in place (or can do without the lead).
 */
export function useLead(id: string | undefined, { notifyOnError = true } = {}) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: leadQueryKeys.detail(organizationId, id ?? ''),
    queryFn: () => fetchLead(id ?? ''),
    enabled: Boolean(id),
    notifyOnError,
  });
}

/**
 * The Unreplied tab's count chip: the viewer's leads awaiting their reply; idle without a viewer.
 * A failed read raises no toast: the chip shows only a number it knows, and the list beside it
 * says when the leads cannot be read.
 */
export function useUnrepliedLeadCount(viewerId: string | null) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: leadQueryKeys.unreplied(organizationId, viewerId),
    queryFn: () => countUnrepliedLeads(viewerId),
    enabled: viewerId !== null,
    notifyOnError: false,
  });
}

// ── Writes ──

/** What a create sends: who the lead is for and its fields. */
export interface LeadCreateVars {
  person: LeadPersonInput;
  fields: LeadFields;
}

/**
 * Create a lead — not optimistic (the drawer shows "Saving…"); on success "Lead #2386 created"
 * and the list refetches with the new lead first (D28).
 */
export function useCreateLead(
  options: CrudMutationOptions<LeadRecord, LeadCreateVars> = {},
) {
  return useAppMutation<LeadRecord, LeadCreateVars>({
    mutationFn: (vars, action) => createLead({ ...vars, ...action }),
    // A new lead can bring its follow-up task and a line in the person's activity.
    invalidateKeys: LEAD_STATUS_WRITE_KEYS,
    successMessage: (lead) =>
      leadToast(LEAD_TOASTS_KEYS.created, { id: displayId.lead(lead.leadNumber) }),
    ...options,
  });
}

/** What a lead save sends. */
export interface LeadUpdateVars {
  lead: LeadRecord;
  /** The changed fields — never the team (a person joins or leaves with {@link useSetLeadInvolved}). */
  fields: LeadChange;
}

/**
 * Save a lead from its drawer — not optimistic, refused when someone saved it meanwhile
 * (`409 record_changed`, the drawer's Reload). "Lead saved", or "<name> → <status>" when the
 * status moved — no Undo: the API has no way back (Q7).
 */
export function useUpdateLead(
  options: CrudMutationOptions<LeadRecord, LeadUpdateVars> = {},
) {
  return useAppMutation<LeadRecord, LeadUpdateVars>({
    mutationFn: ({ lead, fields }, action) =>
      updateLead({
        leadId: lead.id,
        fields,
        expectedUpdatedAt: lead.updatedAt,
        ...action,
      }),
    invalidateKeys: LEAD_STATUS_WRITE_KEYS,
    successMessage: (saved, { lead }) => {
      if (saved.status === lead.status) return leadToast(LEAD_TOASTS_KEYS.saved);
      const status = i18n.t(APP_KEYS.leads.statuses[saved.status], { ns: APP_NS });
      return leadToast(LEAD_TOASTS_KEYS.statusChanged, { name: saved.name, status });
    },
    ...options,
  });
}

/** What a Progress move sends: the lead as read, its new status and the follow-up time it carries. */
export interface LeadMoveVars {
  lead: LeadRecord;
  status: LeadStatus;
  /** The follow-up time to store with it; left alone when absent. */
  followUpAt?: string | null;
  /** The move back an Undo makes — its toast has no Undo of its own. */
  undo?: boolean;
}

/**
 * The status an Undo sends back. Booked (`appointment_scheduled`) is the server's to set — from the
 * person's live booking — and a PATCH to it is always refused (`409 lead_status_by_booking`): the
 * Undo of a close on a Booked lead reopens it as Follow-up, which the server turns back into
 * Booked while the visit stands, and leaves Follow-up when it was cancelled meanwhile (bug 167).
 */
function undoStatusOf(status: LeadStatus): LeadStatus {
  return status === 'appointment_scheduled' ? 'follow_up' : status;
}

/**
 * A move from the lead drawer's Progress (D25) — saved at once, not through the drawer's Save:
 * "<name> → <status>", with the follow-up time when the move carries one, and Undo — which puts
 * the status and the follow-up time back as they were, against the move's own answer (someone who
 * saved since gets `record_changed`). A Booked lead comes back through Follow-up: the server sets
 * Booked again from its live booking, as nobody may set it by hand. Undo runs once per toast.
 *
 * The stamp it sends ({@link moveStampOf}) is the `updated_at` of the lead the member pressed on —
 * or of a fresh read of it, when the lead's read is on its way or marked old at the press (a note
 * the member just wrote) and that read shows the status and the follow-up time as the member saw
 * them. Any other change made meanwhile — a colleague's status or follow-up time — keeps the old
 * stamp, so the server refuses the move (`409 record_changed`, "Reload").
 */
export function useMoveLead() {
  const clock = useAppClock();
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const openLeadNotice = useOpenLeadNotice();
  const mutation = useAppMutation<LeadRecord, LeadMoveVars>({
    refusalNotice: openLeadNotice,
    mutationFn: async ({ lead, status, followUpAt }, action) =>
      updateLead({
        leadId: lead.id,
        fields: { status, ...(followUpAt === undefined ? {} : { followUpAt }) },
        expectedUpdatedAt: await moveStampOf(queryClient, organizationId, lead),
        ...action,
      }),
    invalidateKeys: LEAD_STATUS_WRITE_KEYS,
    onSuccess: (saved, vars) => {
      const status = i18n.t(APP_KEYS.leads.statuses[saved.status], { ns: APP_NS });
      // A lead the server books again (an Undo into Follow-up while the visit stands) reads
      // "<name> → Booked": the follow-up time it carries is not the news.
      const message =
        vars.followUpAt && saved.followUpAt && saved.status !== 'appointment_scheduled'
          ? leadToast(LEAD_TOASTS_KEYS.movedAt, {
              name: saved.name,
              status,
              when: clock.moment(saved.followUpAt),
            })
          : leadToast(LEAD_TOASTS_KEYS.statusChanged, { name: saved.name, status });
      if (vars.undo) {
        notify.success(message);
        return;
      }
      // One move back per toast: a second click of Undo (a double click, a late one) sends nothing.
      let undone = false;
      notify.undo(message, {
        onUndo: () => {
          if (undone) return;
          undone = true;
          mutation.mutate({
            lead: saved,
            status: undoStatusOf(vars.lead.status),
            followUpAt: vars.lead.followUpAt,
            undo: true,
          });
        },
      });
    },
  });
  return mutation;
}

/**
 * The way on from a `409 lead_open_exists` (bug 175) — a Reopen, a new lead for a person who
 * already has one: the button opens the person's open lead, "Open #48" ("Open" when the refusal
 * carries no number), and the words name it without asking to open it — the button does. It
 * needs `details.lead_id`, which the server sends only for a lead the member may open; without
 * it, `undefined`: the standard words, which say what to do without a button. Any other refusal
 * is `undefined` too.
 */
export function openLeadRefusalNotice(
  error: unknown,
  open: (leadId: string) => void,
): RefusalNotice | undefined {
  if (apiErrorReason(error) !== 'lead_open_exists') return undefined;
  const { lead_id: leadId, lead_number: leadNumber } = apiErrorDetails(error);
  if (typeof leadId !== 'string') return undefined;
  const numbered = typeof leadNumber === 'number';
  return {
    ...(numbered && {
      message: i18n.t(ERRORS_KEYS.api.reasons.leadOpenExists, {
        ns: ERRORS_NS,
        context: 'brief',
        number: leadNumber,
      }),
    }),
    action: {
      label: numbered
        ? leadToast(LEAD_TOASTS_KEYS.openLead, { id: displayId.lead(leadNumber) })
        : leadToast(LEAD_TOASTS_KEYS.open),
      onClick: () => open(leadId),
    },
  };
}

/**
 * {@link openLeadRefusalNotice} opening the lead through the app's router. No button outside the
 * router (a test host).
 */
function useOpenLeadNotice(): (error: unknown) => RefusalNotice | undefined {
  const router = useRouter({ warn: false });
  const organizationSlug = useOrganizationStore((state) => state.organizationSlug);
  return (error) => {
    if (!(router && organizationSlug)) return undefined;
    return openLeadRefusalNotice(error, (leadId) => {
      void router.navigate({
        ...organizationLead(organizationSlug, leadId),
        search: true,
        hash: true,
      });
    });
  };
}

/**
 * The `updated_at` a move sends. A note, a call, a message or a booking puts its writer on the
 * lead's team on the server and moves the lead's `updated_at`; the write reads the lead again, and
 * a move pressed before that read answers would send the old stamp and be refused as changed by the
 * member themselves (`409 record_changed`). So when the lead's read is on its way or marked old,
 * the move waits for that read (or asks again) and sends the fresh stamp — only when what the move
 * is about (the status and the follow-up time) is as the member saw it. Only such a fresh read
 * counts: a cached copy that is neither on its way nor marked old never replaces the stamp of the
 * lead the member pressed on. A status or follow-up time changed meanwhile, or a read that fails,
 * keeps the stamp the member saw: the server refuses that move, as it should.
 */
async function moveStampOf(
  queryClient: QueryClient,
  organizationId: string | null,
  lead: LeadRecord,
): Promise<string> {
  const queryKey = leadQueryKeys.detail(organizationId, lead.id);
  const state = queryClient.getQueryState(queryKey);
  if (!state || (state.fetchStatus !== 'fetching' && !state.isInvalidated)) {
    return lead.updatedAt;
  }
  let read: LeadRecord;
  try {
    // Joins the read on its way (the same key), or asks again for a read marked old.
    read = await queryClient.fetchQuery({ queryKey, queryFn: () => fetchLead(lead.id) });
  } catch {
    return lead.updatedAt;
  }
  if (read.status !== lead.status || read.followUpAt !== lead.followUpAt) {
    return lead.updatedAt;
  }
  return read.updatedAt;
}

/** What a claim sends: the lead as the row shows it. */
export interface LeadClaimVars {
  lead: LeadRecord;
  /** The previous owner's name for the toast; `null` when nobody held it. */
  ownerName: string | null;
  /** The drawer's own words ("Claimed by <me> …"). */
  message?: string;
}

/**
 * Claim a lead — "Open · Claim" from the row: "You now own <name> · <owner> stays involved".
 * No Undo: the API has no way back to the previous owner (Q7).
 */
export function useClaimLead(
  options: CrudMutationOptions<LeadRecord, LeadClaimVars> = {},
) {
  const clock = useAppClock();
  return useAppMutation<LeadRecord, LeadClaimVars>({
    mutationFn: ({ lead }, action) => claimLead(lead.id, action.idempotencyKey),
    // A claim moves the lead's claim task too; a refusal reads both again (bug 175).
    invalidateKeys: LEAD_WRITE_KEYS,
    // Who holds it and until when, in the clinic's clock — never the server's ISO time.
    refusalNotice: (error) => {
      const message = leadClaimRefusal(error, clock);
      return message ? { message } : undefined;
    },
    successMessage: (_claimed, { lead, ownerName, message }) =>
      message ??
      (ownerName
        ? leadToast(LEAD_TOASTS_KEYS.claimed, { name: lead.name, owner: ownerName })
        : leadToast(LEAD_TOASTS_KEYS.claimedUnowned, { name: lead.name })),
    ...options,
  });
}

/** What an assignment sends. */
export interface LeadAssignVars {
  lead: LeadRecord;
  ownerId: string;
  /** The new owner's name for the toast. */
  ownerName: string;
  /** The caller's own words — a take-over says "You now own …". */
  message?: string;
}

/**
 * Assign a lead (`owner_membership_id`; a new owner starts a hold and the previous one stays
 * involved) — "<name> is now assigned", or the caller's words; no Undo (Q7). The server tells the
 * new owner in the app; the toast does not say so, as they may have switched that off.
 */
export function useAssignLead(
  options: CrudMutationOptions<LeadRecord, LeadAssignVars> = {},
) {
  return useAppMutation<LeadRecord, LeadAssignVars>({
    mutationFn: ({ lead, ownerId }, action) =>
      updateLead({ leadId: lead.id, fields: { ownerId }, ...action }),
    invalidateKeys: LEAD_WRITE_KEYS,
    successMessage: (_assigned, { ownerName, message }) =>
      message ?? leadToast(LEAD_TOASTS_KEYS.assigned, { name: ownerName }),
    ...options,
  });
}

/** Release a lead to the team — "Released to the team · anyone can claim"; no Undo (Q7). */
export function useReleaseLead(
  options: CrudMutationOptions<LeadRecord, LeadRecord> = {},
) {
  return useAppMutation<LeadRecord, LeadRecord>({
    mutationFn: (lead, action) => releaseLead(lead.id, action.idempotencyKey),
    // A release moves the lead's claim task too (the same keys as a claim).
    invalidateKeys: LEAD_WRITE_KEYS,
    successMessage: () => leadToast(LEAD_TOASTS_KEYS.released),
    ...options,
  });
}

/** What an involved change sends: the lead, the one member, and whether they join or leave. */
export interface LeadInvolvedVars {
  id: string;
  /** The member the "+" or "×" was pressed on. */
  memberId: string;
  /** `true` for "+", `false` for "×". */
  involved: boolean;
}

/** A lead's read with one member on or off its team — the press shows at once. */
function withInvolved(
  data: unknown,
  { id, memberId, involved }: LeadInvolvedVars,
): unknown {
  const lead = data as LeadRecord;
  if (lead.id !== id || !Array.isArray(lead.involvedIds)) return data;
  const others = lead.involvedIds.filter((id) => id !== memberId);
  return { ...lead, involvedIds: involved ? [...others, memberId] : others };
}

/**
 * Add or take off one person on a lead's team — the people popover's "+" and "×" (bug 123). Each
 * press sends only that person (`POST …/involved-members`, `DELETE …/involved-members/{id}`), never
 * the whole list read earlier, so three quick "+" on a slow line all land and a colleague's add —
 * or a note's writer, who joins on the server — is never dropped. The press shows at once on the
 * lead's read, which is read again after the last answer. Presses on one person of one lead run
 * in order (`serialize`): a "×" pressed while its "+" is on its way is sent once the "+" has its
 * answer, so the server ends as the last press left it; a double click of one "+" joins it. Each
 * press is its own action with its own key — a "+" after "×" never replays an earlier "+" whose
 * answer was lost. A refused press takes back only its own change (`undo`), never a colleague's
 * chip still on its way. No toast; an eleventh person is refused in words (`lead_involved_full`).
 */
export function useSetLeadInvolved() {
  const organizationId = useOrganizationId();
  return useAppMutation<LeadRecord | null, LeadInvolvedVars>({
    mutationFn: async ({ id, memberId, involved }, action) => {
      if (involved) {
        return addLeadInvolved({ leadId: id, membershipId: memberId, ...action });
      }
      await removeLeadInvolved({ leadId: id, membershipId: memberId });
      return null;
    },
    invalidateKeys: LEAD_WRITE_KEYS,
    // One line per person of a lead: their "+" and "×" land in the order pressed.
    serialize: ({ id, memberId }) => `${id}:${memberId}`,
    optimisticQueries: {
      // Every lead read of the clinic: only the pressed lead's changes.
      queryKey: [...leadQueryKeys.all, organizationId, 'detail'],
      update: withInvolved,
      // A refusal takes back this press alone, on the lead as it shows now.
      undo: (data, vars) => withInvolved(data, { ...vars, involved: !vars.involved }),
    },
  });
}

/** What a confirmed lead delete sends: the record and the Reason confirm's choice. */
export interface LeadDeleteVars {
  id: string;
  reason: DeleteReason;
  note: string | null;
}

/**
 * Remove a lead — optimistic: the row leaves every cached list page at once and comes back if
 * the write fails. The lists, counts and people (⌘K no longer offers the lead, bug 172) refresh
 * — not the lead's own read, which would answer 404 while its drawer closes. No toast of its
 * own: the Reason confirm's "removed · <reason>" with Undo runs {@link useRestoreLead}.
 */
export function useDeleteLead(options: CrudMutationOptions<void, LeadDeleteVars> = {}) {
  const organizationId = useOrganizationId();
  return useAppMutation<void, LeadDeleteVars, unknown, LeadRecord>({
    mutationFn: ({ id, reason, note }) => deleteLead({ leadId: id, reason, note }),
    invalidateKeys: [
      leadQueryKeys.lists(organizationId),
      leadQueryKeys.unrepliedCounts(organizationId),
      contactQueryKeys.all,
    ],
    optimisticInfinite: {
      queryKey: leadQueryKeys.lists(organizationId),
      update: (rows, { id }) => rows.filter((lead) => lead.id !== id),
    },
    ...options,
  });
}

/** Put a removed lead back — the Undo of its "removed" toast; silent on success; ⌘K offers it again. */
export function useRestoreLead(options: CrudMutationOptions<LeadRecord, string> = {}) {
  return useAppMutation<LeadRecord, string>({
    mutationFn: (id, action) => restoreLead(id, action.idempotencyKey),
    // A restored lead is open again: its tasks and the person's activity come back with it.
    invalidateKeys: LEAD_STATUS_WRITE_KEYS,
    ...options,
  });
}
