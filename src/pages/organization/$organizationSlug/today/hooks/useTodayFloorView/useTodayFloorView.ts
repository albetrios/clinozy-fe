import { useCallback, useMemo } from 'react';

import { appToday } from '@/shared/api/app/app-time.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useBranchFilter } from '@/shared/hooks/useBranchFilter/index.ts';
import { useAppTimeZone } from '@/shared/hooks/useClinicTimeZone/index.ts';
import { useListLoadError } from '@/shared/hooks/useListLoadError/index.ts';
import { useTodayEnquiries, useTodayFloor } from '@/shared/hooks/useTodayFloor/index.ts';

import {
  groupTodayLanes,
  type TodayFloorFailures,
  type TodayLanes,
  todayPulse,
} from '../../today.lanes.ts';

/** Both reads share one toast: a floor that fails over its last copy says so once. */
const LIST_ID = 'today-floor';

/** What the room shows of the floor. */
export interface TodayFloorView {
  lanes: TodayLanes;
  /** The pulse's counts; null while the day's bookings could not be read. */
  pulse: ReturnType<typeof todayPulse> | null;
  /** The reads that failed with nothing to show: their lanes say why, and claim no count. */
  failures: TodayFloorFailures;
  /** The first load: the page wears its skeleton (later visits read the cache at once). */
  loading: boolean;
}

/**
 * The floor as the room shows it (KICKOFF §6.2 Route and data, States): the
 * day's bookings — for a member who reads appointments — and the open enquiries — for a member
 * who reads leads — in
 * the header's branches (the D32 preference, read once it has loaded), polled
 * every 60s; their lanes and the pulse. A read that fails with nothing to show is its lanes'
 * `failures` — never an empty clinic; one that fails over its last copy keeps it and toasts
 * "Couldn’t load this list · connection dropped. Showing the last copy." with Retry, once.
 */
export function useTodayFloorView(): TodayFloorView {
  const { branchIds, isPending: branchesPending } = useBranchFilter();
  const access = useAppAccess();
  // Each lane is read only with its code: the floor `appointment:read`, the enquiries `lead:read`.
  const readsFloor = access.isResolved && access.can('appointments', 'view');
  const readsEnquiries = access.can('leads', 'view');
  // The floor is the clinic's today: a zone changed in Settings reads the new day's floor.
  const clinicZone = useAppTimeZone();
  const params = { branchIds, date: appToday(new Date(), clinicZone) };
  const options = { enabled: !branchesPending, notifyOnError: false };
  const floor = useTodayFloor(params, options);
  const enquiries = useTodayEnquiries(params, {
    ...options,
    enabled: options.enabled && readsEnquiries,
  });
  const enquiriesPending = readsEnquiries && enquiries.isPending;
  const floorPending = !access.isResolved || (readsFloor && floor.isPending);
  const { refetch: refetchFloor } = floor;
  const { refetch: refetchEnquiries } = enquiries;
  const retry = useCallback(() => {
    void refetchFloor();
    void refetchEnquiries();
  }, [refetchFloor, refetchEnquiries]);
  const bookings = useListLoadError(
    {
      isError: readsFloor && floor.isError,
      error: floor.error,
      errorUpdateCount: readsFloor ? floor.errorUpdateCount : 0,
      refetch: retry,
      rows: floor.data,
      isPending: floorPending,
      isFetching: floor.isFetching,
    },
    LIST_ID,
  );
  const asked = useListLoadError(
    {
      isError: readsEnquiries && enquiries.isError,
      error: enquiries.error,
      errorUpdateCount: readsEnquiries ? enquiries.errorUpdateCount : 0,
      refetch: retry,
      rows: enquiries.data,
      isPending: enquiriesPending,
      isFetching: enquiries.isFetching,
    },
    LIST_ID,
  );
  const lanes = useMemo(
    () => groupTodayLanes(bookings.rows, asked.rows),
    [bookings.rows, asked.rows],
  );
  return {
    lanes,
    pulse: bookings.failure ? null : todayPulse(lanes),
    failures: { floor: bookings.failure, enquiries: asked.failure },
    loading: (floorPending && !bookings.failure) || (enquiriesPending && !asked.failure),
  };
}
