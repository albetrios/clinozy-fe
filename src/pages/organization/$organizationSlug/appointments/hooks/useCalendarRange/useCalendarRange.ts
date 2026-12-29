import {
  type AppointmentCalendarView,
  appointmentViewRange,
} from '@/shared/api/app/appointment-views.ts';
import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { useAppointmentRange } from '@/shared/hooks/useAppointments/index.ts';
import { useBranchFilter } from '@/shared/hooks/useBranchFilter/index.ts';
import { useListLoadError } from '@/shared/hooks/useListLoadError/index.ts';

import { appointmentRangeParamsOf } from '../../appointments.params.ts';
import { useAppointmentsNavigation } from '../useAppointmentsNavigation/index.ts';

/** What a calendar draws from its read. */
export interface CalendarRead {
  /** The days the view shows, `from` to `to`. */
  range: { from: string; to: string };
  /** The range's bookings in slot order — the last range's while a new one loads. */
  rows: readonly AppointmentRow[];
  /** Nothing read yet: the board draws its grid without blocks. */
  pending: boolean;
  /** The rows are the last range's: the board shows them as the in-place skeleton. */
  refreshing: boolean;
  /** The range could not be read and none of it is on screen: `CalendarCard` draws it in the board's place. */
  failure: LoadFailure | null;
}

/** No bookings of this range — one array, so the last copy never changes under a new range. */
const NO_ROWS: readonly AppointmentRow[] = [];

/**
 * A calendar's bookings (`GET /app/appointments`, every page of the range):
 * the days the view shows around the URL's anchor, with the page's filters and
 * the header's branches — every doctor when the view counts each doctor
 * itself (the Day). A range that cannot be read says so in the board's place
 * (`failure`), never as a week without bookings: another range's bookings are
 * no copy of it. A later read that fails keeps this range's bookings under the
 * "Couldn’t load this list" toast with Retry (§6.0), as the Agenda does.
 */
export function useCalendarRange(
  view: AppointmentCalendarView,
  doctors: 'picked' | 'every' = 'picked',
): CalendarRead {
  const navigation = useAppointmentsNavigation();
  const { branchIds, isPending: branchesPending } = useBranchFilter();
  const range = appointmentViewRange(view, navigation.anchor);
  const read = useAppointmentRange(
    appointmentRangeParamsOf(navigation.search, {
      ...range,
      branchIds,
      doctors,
    }),
    { notifyOnError: false, enabled: !branchesPending },
  );
  const { failure } = useListLoadError(
    {
      isError: read.isError,
      error: read.error,
      refetch: () => void read.refetch(),
      rows: read.isPlaceholderData ? NO_ROWS : read.data,
      isPending: read.isPending,
      errorUpdateCount: read.errorUpdateCount,
      isFetching: read.isFetching,
    },
    'appointments',
  );
  return {
    range,
    rows: read.data ?? NO_ROWS,
    pending: read.isPending && failure === null,
    refreshing: read.isPlaceholderData,
    failure,
  };
}
