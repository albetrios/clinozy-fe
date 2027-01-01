import { z } from 'zod';

import { api, type ApiData } from '@/core/http/api.ts';
import type { operations } from '@/core/http/openapi-types.d.ts';
import { wireSchema } from '@/core/http/wire-schema.ts';
import { servedTone } from '@/shared/app/app-tone-label.ts';

import { clockTimeSchema, weekdaySchema } from './app-schema.ts';
import { branchQueryKeys } from './branches-api.ts';
import type { AppBranch, BranchInput, BranchSave } from './branches-contracts.ts';

/*
 * The Branches room's reads and writes on clinozy-be (KICKOFF §6.12 Branches, D6): every branch,
 * open and closed (`GET /app/branches?include_inactive=true`), a new one (`POST`) and an edit
 * (`PATCH`, closing one included — there is no delete), each with its team in the same call. Kept
 * apart from `branches-api.ts`, which the shell's branch picker loads on every page: these load
 * with the room.
 */

/**
 * The Branches tab's list key, carrying the organization — under `branchQueryKeys.all`, so a write
 * refreshes the picker too.
 */
export const branchListKey = (organizationId: string | null) =>
  [...branchQueryKeys.all, organizationId, 'list'] as const;

type ApiBranch = NonNullable<ApiData<'/app/branches/{branch_id}', 'get'>>;

const branchWire = wireSchema<ApiBranch>()(
  z.object({
    id: z.string(),
    name: z.string(),
    tone: z.string(),
    is_main: z.boolean(),
    is_active: z.boolean(),
    address_line_one: z.string(),
    address_line_two: z.string().nullable(),
    area: z.string(),
    city: z.string(),
    state: z.string(),
    postal_code: z.string(),
    phone: z.string(),
    email: z.string(),
    gst_number: z.string().nullable(),
    review_link: z.string().nullish(),
    opens_at: clockTimeSchema,
    closes_at: clockTimeSchema,
    working_days: z.array(weekdaySchema),
    default_doctor_membership_id: z.string().nullable(),
    default_front_desk_membership_id: z.string().nullable(),
    default_therapist_membership_id: z.string().nullable(),
    default_pharmacist_membership_id: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
  }),
);

/** A wire branch as the room reads it. */
function toAppBranch(row: z.output<typeof branchWire>): AppBranch {
  return {
    id: row.id,
    name: row.name,
    tone: servedTone(row.tone, row.name),
    isMain: row.is_main,
    active: row.is_active,
    addressLine1: row.address_line_one,
    addressLine2: row.address_line_two,
    area: row.area,
    city: row.city,
    state: row.state,
    pin: row.postal_code,
    phone: row.phone,
    email: row.email,
    gstNumber: row.gst_number,
    reviewLink: row.review_link ?? null,
    opensAt: row.opens_at,
    closesAt: row.closes_at,
    workingDays: row.working_days,
    defaultDoctorId: row.default_doctor_membership_id,
    defaultDeskId: row.default_front_desk_membership_id,
    defaultTherapistId: row.default_therapist_membership_id,
    defaultPharmacistId: row.default_pharmacist_membership_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The branches' order (`users.md:87`): the main branch first, then as they were opened. */
function byMainThenOpened(a: AppBranch, b: AppBranch): number {
  return Number(b.isMain) - Number(a.isMain) || a.createdAt.localeCompare(b.createdAt);
}

/**
 * Every branch, open and closed — the Branches tab lists the closed ones as "Closed"
 * (`users.md:95`) — the main branch first, then as they were opened. One answer (no paging).
 */
export async function fetchBranches(): Promise<AppBranch[]> {
  const response = await api.get('/app/branches', {
    query: { include_inactive: 'true' },
  });
  return z
    .array(branchWire)
    .parse(response.data ?? [])
    .map(toAppBranch)
    .sort(byMainThenOpened);
}

/** The members `PUT`'s answer `meta`, which `ApiData` (the `data` only) does not reach. */
type ApiTeamSaveMeta = NonNullable<
  operations['putAppBranchesBybranch_idMembers']['responses'][200]['content']['application/json']['meta']
>;

/**
 * `meta.removed_members` (#202): who a team save took off the branch, each with the visits still
 * booked with them there from today on — those stay booked. Checked against the members `PUT`'s
 * type; a branch edit's `PATCH` carries the same key when its team changed.
 */
const removedMembersWire = wireSchema<ApiTeamSaveMeta['removed_members']>()(
  z.array(
    z.object({
      membership_id: z.string(),
      upcoming_appointments: z.number().int().nonnegative(),
    }),
  ),
);
const teamSaveMetaWire = z.object({ removed_members: removedMembersWire });

/** Someone a save took off the branch, and how many visits they still have to come there. */
export interface RemovedBranchMember {
  /** `mem_…` — named on screen from the Team, never shown. */
  membershipId: string;
  comingVisits: number;
}

/**
 * Who a save's answer says it took off the branch. None from a server that does not say (an
 * older one, or a save that changed no team), or says it in another shape — the save itself
 * stands either way.
 */
function removedMembersOf(meta: unknown): RemovedBranchMember[] {
  const parsed = teamSaveMetaWire.safeParse(meta ?? {});
  if (!parsed.success) return [];
  return parsed.data.removed_members.map((row) => ({
    membershipId: row.membership_id,
    comingVisits: row.upcoming_appointments,
  }));
}

/** A saved branch, with who the save took off it. */
export interface SavedBranch {
  branch: AppBranch;
  /** Empty when nobody left, or the server does not say. */
  removedMembers: RemovedBranchMember[];
}

/** A save's fields on the wire. */
function branchBody(input: BranchInput) {
  return {
    name: input.name,
    tone: input.tone,
    is_active: input.active,
    address_line_one: input.addressLine1,
    address_line_two: input.addressLine2,
    area: input.area,
    city: input.city,
    state: input.state || undefined,
    postal_code: input.pin,
    phone: input.phone,
    email: input.email,
    gst_number: input.gstNumber,
    review_link: input.reviewLink,
    working_days: input.workingDays,
    opens_at: input.opensAt,
    closes_at: input.closesAt,
    default_doctor_membership_id: input.defaultDoctorId,
    default_front_desk_membership_id: input.defaultDeskId,
    default_therapist_membership_id: input.defaultTherapistId,
    default_pharmacist_membership_id: input.defaultPharmacistId,
  };
}

/**
 * Save a branch (`users.md:179–198`; H:5220–5222) and, when its team is sent, who works there —
 * one request, all of it or none (`membership_ids`). A new one is a `POST` (`branch:create`; no
 * team named → its creator, D13), an edit a `PATCH` (`branch:update`, with `expected_updated_at`:
 * `409 record_changed` when someone saved first). A name another branch has is a 409
 * (`branchNameExists`), closing one with visits to come `409 branch_has_coming_visits`; a broken
 * rule a 400 naming its field. Answers the branch and who the save took off it
 * (`meta.removed_members`, #202), with the visits they still have to come there.
 */
export async function saveBranch({
  save: { branch, input, memberIds },
  idempotencyKey,
}: {
  save: BranchSave;
  idempotencyKey?: string;
}): Promise<SavedBranch> {
  const body = {
    ...branchBody(input),
    ...(memberIds ? { membership_ids: [...memberIds] } : {}),
  };
  const response = branch
    ? await api.patch('/app/branches/{branch_id}', {
        params: { branch_id: branch.id },
        body: { ...body, expected_updated_at: branch.updatedAt },
        idempotencyKey,
      })
    : await api.post('/app/branches', { body, idempotencyKey });
  return {
    branch: toAppBranch(branchWire.parse(response.data)),
    removedMembers: removedMembersOf(response.meta),
  };
}
