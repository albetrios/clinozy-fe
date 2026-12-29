import {
  AppointmentForm,
  CancelVisitConfirm,
} from '@/shared/forms/AppointmentForm/index.ts';

import type { useLeadBooking } from '../../hooks/useLeadBooking/index.ts';

/** The booking forms over the lead drawer: book, reschedule, and cancel's confirm. */
export function LeadBookingForms({
  booking,
}: {
  booking: ReturnType<typeof useLeadBooking>;
}) {
  const { form, cancelling, closeForm, closeCancel } = booking;
  return (
    <>
      {form?.mode === 'reschedule' ? (
        <AppointmentForm
          open
          mode="reschedule"
          appointmentId={form.appointment.id}
          appointment={form.appointment}
          onClose={closeForm}
        />
      ) : (
        <AppointmentForm
          open={form !== null}
          mode="create"
          prefill={form?.prefill}
          onClose={closeForm}
        />
      )}
      {cancelling ? (
        <CancelVisitConfirm row={cancelling} open onClose={closeCancel} />
      ) : null}
    </>
  );
}
