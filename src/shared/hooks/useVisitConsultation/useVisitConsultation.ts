import type { QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { readNow } from '@/core/http/queryClient.ts';
import {
  appointmentQueryKeys,
  fetchAppointment,
  fetchPersonAppointments,
} from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRecord } from '@/shared/api/app/appointments-contracts.ts';
import { fetchAllInvoices, invoiceQueryKeys } from '@/shared/api/app/invoices-api.ts';
import { fetchAllOfferings, offeringQueryKeys } from '@/shared/api/app/offerings-api.ts';
import {
  consultationInvoiceParams,
  consultationToBill,
  type VisitConsultation,
} from '@/shared/api/app/visit-consultation.ts';
import { usePersonAppointments } from '@/shared/hooks/useAppointments/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOfferings } from '@/shared/hooks/useOfferings/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/** What {@link useVisitConsultation} answers. */
export interface VisitConsultationResult {
  /** What the consultation asks of the bill; undefined until every read it needs is in. */
  data: VisitConsultation | undefined;
  /** It is on its way: a read still runs, or the booking is not known yet. */
  isPending: boolean;
  /** A read it needs failed and has nothing to show. */
  isError: boolean;
  /** Read it again. */
  refetch: () => Promise<void>;
}

/**
 * What a visit's consultation still asks of its bill ({@link consultationToBill}), from the
 * catalogue, the person's bookings and their invoices up to its day; every invoice write
 * refreshes it. A booking of another type reads nothing and has nothing to bill.
 *
 * @remarks
 * A failed read raises no toast: the caller shows it in place, with Retry.
 */
export function useVisitConsultation(
  booking: AppointmentRecord | null,
  { enabled }: { enabled: boolean },
): VisitConsultationResult {
  const organizationId = useOrganizationId();
  const reads = enabled && booking?.type === 'consultation';
  const quiet = { enabled: reads, notifyOnError: false };
  const params = booking ? consultationInvoiceParams(booking) : {};
  const offerings = useOfferings(quiet);
  const bookings = usePersonAppointments(booking?.contactId, quiet);
  const invoices = useAppQuery({
    queryKey: invoiceQueryKeys.every(organizationId, params),
    queryFn: () => fetchAllInvoices(params),
    ...quiet,
    enabled: reads && organizationId !== null,
  });

  const data = useMemo(() => {
    if (!booking) return undefined;
    if (booking.type !== 'consultation') {
      return consultationToBill({ booking, bookings: [], invoices: [], offerings: [] });
    }
    if (!(reads && offerings.data && bookings.data && invoices.data)) return undefined;
    return consultationToBill({
      booking,
      bookings: bookings.data,
      invoices: invoices.data,
      offerings: offerings.data,
    });
  }, [booking, reads, offerings.data, bookings.data, invoices.data]);

  const queries = [offerings, bookings, invoices];
  const isError =
    reads && queries.some((query) => query.isError && query.data === undefined);
  return {
    data,
    isPending: enabled && data === undefined && !isError,
    isError,
    refetch: async () => {
      if (reads) await Promise.all(queries.map((query) => query.refetch()));
    },
  };
}

/**
 * The same answer from the server as it stands now, past every cached copy — what a new bill
 * starts from, and what its save checks again (D4). `read` is how each read fails:
 * `readBeforeSaving` for a save, so that a failure says nothing was saved.
 */
export async function readVisitConsultation(
  client: QueryClient,
  {
    organizationId,
    appointmentId,
    read = readNow,
  }: {
    organizationId: string | null;
    appointmentId: string;
    read?: typeof readNow;
  },
): Promise<VisitConsultation> {
  const booking = await read(client, {
    queryKey: appointmentQueryKeys.detail(organizationId, appointmentId),
    queryFn: () => fetchAppointment(appointmentId),
    staleTime: 0,
  });
  if (booking.type !== 'consultation') {
    return consultationToBill({ booking, bookings: [], invoices: [], offerings: [] });
  }
  const params = consultationInvoiceParams(booking);
  const [offerings, bookings, invoices] = await Promise.all([
    read(client, {
      queryKey: offeringQueryKeys.list(organizationId),
      queryFn: fetchAllOfferings,
      staleTime: 0,
    }),
    read(client, {
      queryKey: appointmentQueryKeys.person(organizationId, booking.contactId),
      queryFn: () => fetchPersonAppointments(booking.contactId),
      staleTime: 0,
    }),
    read(client, {
      queryKey: invoiceQueryKeys.every(organizationId, params),
      queryFn: () => fetchAllInvoices(params),
      staleTime: 0,
    }),
  ]);
  return consultationToBill({ booking, bookings, invoices, offerings });
}
