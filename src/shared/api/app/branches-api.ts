import { z } from 'zod';

import { api, type ApiData } from '@/core/http/api.ts';
import { wireSchema } from '@/core/http/wire-schema.ts';

import {
  clockTimeSchema,
  type Tone,
  toneSchema,
  type Weekday,
  weekdaySchema,
} from './app-schema.ts';

/** TanStack Query keys for the clinic's branches. */
export const branchQueryKeys = {
  all: ['app', 'branches'] as const,
  /** The member's branches in one organization. */
  active: (organizationId: string | null) =>
    [...branchQueryKeys.all, 'active', organizationId] as const,
};

/** One row of `GET /app/branches/my`, as the API types it. */
type ApiMyBranch = NonNullable<ApiData<'/app/branches/my', 'get'>>[number];

const myBranchWire = wireSchema<ApiMyBranch>()(
  z.object({
    id: z.string(),
    name: z.string(),
    tone: toneSchema,
    is_main: z.boolean(),
    opens_at: clockTimeSchema,
    closes_at: clockTimeSchema,
    working_days: z.array(weekdaySchema),
    // clinozy-be returns it to every member since feat-payment-celebration; absent before.
    review_link: z.string().nullish(),
    // The branch's default doctor (`mem_…`), preselected where a visit is booked there; clinozy-be
    // sends it since fix-booking-branches-and-doctors (null when unset), absent before.
    default_doctor_membership_id: z.string().nullish(),
  }),
);

/** A branch the member can pick: the header picker, the Filters popovers, the booking rules. */
export interface BranchOption {
  /** `brn_…`. */
  id: string;
  name: string;
  tone: Tone;
  isMain: boolean;
  /** `HH:mm`, clinic-local. */
  opensAt: string;
  closesAt: string;
  workingDays: Weekday[];
  /** The branch's Google review link (`https://…`); null when not set. */
  reviewLink: string | null;
  /**
   * The branch's default doctor (`mem_…`): the doctor a visit booked here starts with when the
   * patient has no usual doctor. Null when none is set or the server does not send it; a test
   * double may leave it out, which reads as none.
   */
  defaultDoctorId?: string | null;
}

/** A wire row as the rooms read it. */
function toBranchOption(row: z.output<typeof myBranchWire>): BranchOption {
  return {
    id: row.id,
    name: row.name,
    tone: row.tone,
    isMain: row.is_main,
    opensAt: row.opens_at,
    closesAt: row.closes_at,
    workingDays: row.working_days,
    reviewLink: row.review_link ?? null,
    defaultDoctorId: row.default_doctor_membership_id ?? null,
  };
}

/**
 * The active branches the member works in — every active branch for a member holding
 * `branch:read` — the main branch first, then by name (`GET /app/branches/my`, any member; the
 * server orders them).
 */
export async function fetchActiveBranches(): Promise<BranchOption[]> {
  const response = await api.get('/app/branches/my');
  return z
    .array(myBranchWire)
    .parse(response.data ?? [])
    .map(toBranchOption);
}
