import i18n from '@/lib/i18n/i18n.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import type { DeleteReason, LeadStatus } from '@/shared/api/app/app-schema.ts';
import { contactQueryKeys } from '@/shared/api/app/contacts-api.ts';
import {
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
  restoreLead,
  updateLead,
} from '@/shared/api/app/leads-api.ts';
import type {
  LeadFields,
  LeadListParams,
  LeadRecord,
} from '@/shared/api/app/leads-contracts.ts';
import { messageQueryKeys } from '@/shared/api/app/messages-api.ts';
import { taskQueryKeys } from '@/shared/api/app/tasks-api.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { useAppClock } from '@/shared/hooks/useAppClock/index.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import type { CrudMutationOptions } from '@/shared/hooks/useCreate/index.ts';
import {
  type CursorListResult,
  useCursorList,
} from '@/shared/hooks/useCursorList/index.ts';
import { useListLoadError } from '@/shared/hooks/useListLoadError/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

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
    invalidateKeys: [leadQueryKeys.all, contactQueryKeys.all],
    successMessage: (lead) =>
      leadToast(LEAD_TOASTS_KEYS.created, { id: displayId.lead(lead.leadNumber) }),
    ...options,
  });
}

/** What a lead save sends. */
export interface LeadUpdateVars {
  lead: LeadRecord;
  fields: Partial<LeadFields>;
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
 * A move from the lead drawer's Progress (D25) — saved at once, not through the drawer's Save, and
 * refused when someone saved the lead meanwhile (`409 record_changed`): "<name> → <status>", with
 * the follow-up time when the move carries one, and Undo — which puts the status and the
 * follow-up time back as they were, against the move's own answer (someone who saved since gets
 * `record_changed`). A Booked lead comes back through Follow-up: the server sets Booked again from
 * its live booking, as nobody may set it by hand. Undo runs once per toast.
 */
export function useMoveLead() {
  const clock = useAppClock();
  const mutation = useAppMutation<LeadRecord, LeadMoveVars>({
    mutationFn: ({ lead, status, followUpAt }, action) =>
      updateLead({
        leadId: lead.id,
        fields: { status, ...(followUpAt === undefined ? {} : { followUpAt }) },
        expectedUpdatedAt: lead.updatedAt,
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
  return useAppMutation<LeadRecord, LeadClaimVars>({
    mutationFn: ({ lead }, action) => claimLead(lead.id, action.idempotencyKey),
    invalidateKeys: [leadQueryKeys.all],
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
    invalidateKeys: [leadQueryKeys.all],
    successMessage: () => leadToast(LEAD_TOASTS_KEYS.released),
    ...options,
  });
}

/** What an involved change sends: the new list. */
export interface LeadInvolvedVars {
  id: string;
  involvedIds: readonly string[];
}

/**
 * Add or remove someone involved — the people popover's toggle; applies at once, with no
 * stale check (a toggle carries no read) and no toast.
 */
export function useSetLeadInvolved() {
  return useAppMutation<LeadRecord, LeadInvolvedVars>({
    mutationFn: ({ id, involvedIds }, action) =>
      updateLead({ leadId: id, fields: { involvedIds: [...involvedIds] }, ...action }),
    invalidateKeys: LEAD_WRITE_KEYS,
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
    invalidateKeys: [leadQueryKeys.all, contactQueryKeys.all],
    ...options,
  });
}
