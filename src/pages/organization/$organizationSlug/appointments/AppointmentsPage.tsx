import { Outlet } from '@tanstack/react-router';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import { TooltipProvider } from '@/shared/components/ui/tooltip.tsx';

import { APPOINTMENTS_KEYS, APPOINTMENTS_NS } from './appointments.constants.ts';
import { AppointmentActionsProvider } from './components/AppointmentActions/index.ts';
import { AppointmentDialog } from './components/AppointmentDialog/index.ts';
import { AppointmentsAgenda } from './components/AppointmentsAgenda/index.ts';
import { AppointmentsDay } from './components/AppointmentsDay/index.ts';
import { AppointmentsMonth } from './components/AppointmentsMonth/index.ts';
import { AppointmentsToolbar } from './components/AppointmentsToolbar/index.ts';
import { AppointmentsWeek } from './components/AppointmentsWeek/index.ts';
import { useAppointmentsView } from './hooks/useAppointmentsView/index.ts';

/**
 * The Month on a phone fills the screen, and is never squashed under its rows'
 * least height: past that the room outgrows `<main>`, which scrolls it whole.
 * It ends above a showing notice, and — once it scrolls — above the tab bar:
 * `<main>`'s own bottom padding is behind an outgrown room, so the `after:`
 * strip repeats it (never more than it, or a month that fits would scroll),
 * with the cookie card's height on a low screen, where the month always scrolls.
 */
const PHONE_MONTH = {
  room: cn(
    'max-md:relative max-md:min-h-auto max-md:mb-(--floating-notice-height)',
    "max-md:after:pointer-events-none max-md:after:absolute max-md:after:top-full max-md:after:h-[calc(var(--floating-bottom-offset,0rem)+env(safe-area-inset-bottom,0rem)+var(--floating-notice-height,0rem))] max-md:after:w-px max-md:after:content-['']",
    'max-sm:after:h-[calc(var(--floating-bottom-offset,0rem)+env(safe-area-inset-bottom,0rem)+var(--floating-notice-height,0rem)+0.6875rem+var(--consent-card-height,0px))]',
    'max-md:low:after:h-[calc(var(--floating-bottom-offset,0rem)+env(safe-area-inset-bottom,0rem)+var(--floating-notice-height,0rem)+0.75rem+var(--consent-card-height,0px))]',
  ),
  panel: 'max-md:min-h-auto',
} as const;

/**
 * Appointments room (KICKOFF §6.4). The toolbar, then the view in its card:
 * the Agenda (L-36b) or the Day, Week and Month calendars (L-37). Its dialog
 * routes — New appointment (`create/`) and the appointment drawer
 * (`$appointmentId/`) — render nothing: this page reads the URL and opens the
 * appointment form over itself (L-38); the route already answers a dead link
 * with the page and "Appointment not found". The view follows the URL (D27;
 * Week renders Day on a phone, the URL replaced to match).
 */
export function AppointmentsPage() {
  const { t } = useTranslation(APPOINTMENTS_NS);
  const view = useAppointmentsView();
  const panelId = useId();
  return (
    <AppointmentActionsProvider>
      <TooltipProvider>
        <section
          data-testid="appointments-page"
          data-view={view}
          className={cn(
            'bg-canvas flex min-h-0 flex-1 flex-col',
            view === 'month' && PHONE_MONTH.room,
          )}
        >
          <AppointmentsToolbar view={view} panelId={panelId} />
          <div
            id={panelId}
            role="tabpanel"
            aria-label={t(APPOINTMENTS_KEYS.toolbar.views[view])}
            className={cn(
              'm-(--room-card-margin) flex min-h-0 flex-1 flex-col',
              view === 'month' && PHONE_MONTH.panel,
            )}
          >
            {view === 'agenda' ? <AppointmentsAgenda /> : null}
            {view === 'day' ? <AppointmentsDay /> : null}
            {view === 'week' ? <AppointmentsWeek /> : null}
            {view === 'month' ? <AppointmentsMonth /> : null}
          </div>
          <Outlet />
        </section>
        <AppointmentDialog />
      </TooltipProvider>
    </AppointmentActionsProvider>
  );
}
