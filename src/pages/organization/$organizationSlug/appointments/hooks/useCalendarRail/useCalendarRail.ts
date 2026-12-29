import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';

import { type CalendarRail, calendarRail } from '../../appointments.calendar.ts';

/**
 * The hours the Day and the Week draw: 9 am to 10 pm, opened out to the hours of the branches the
 * header shows and to every visit read, so no visit is above or below the board.
 */
export function useCalendarRail(rows: readonly AppointmentRow[]): CalendarRail {
  const { openBranches } = useBranches();
  const { preferences } = usePreferences();
  const { branchFilter } = preferences;
  const shown = openBranches.filter(
    (branch) => branchFilter.length === 0 || branchFilter.includes(branch.id),
  );
  return calendarRail(rows, shown);
}
