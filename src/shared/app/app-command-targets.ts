import { organizationAppointmentCreate } from '@/lib/routes/appointments-builders.ts';
import {
  organizationInvoice,
  organizationInvoiceCreate,
  organizationInvoiceEdit,
} from '@/lib/routes/invoice-builders.ts';
import { organizationLead, organizationLeadCreate } from '@/lib/routes/leads-builders.ts';
import { organizationMedicalCreate } from '@/lib/routes/medical-builders.ts';
import {
  organizationPatient,
  organizationPatientEdit,
  organizationPrescriptionCreate,
} from '@/lib/routes/patient-file-builders.ts';
import { organizationPatientCreate } from '@/lib/routes/patients-builders.ts';
import {
  organizationPaymentEdit,
  organizationPaymentReceive,
} from '@/lib/routes/payments-builders.ts';

import { APP_SECTION_ROUTES } from './app-home.ts';

/** One clinic destination of ⌘K, or of a room's row action. */
export type AppCommandTarget =
  | 'newLead'
  | 'newAppointment'
  | 'newPatient'
  | 'newReceipt'
  | 'paymentEdit'
  | 'newInvoice'
  | 'openTasks'
  | 'patient'
  | 'patientEdit'
  | 'lead'
  | 'invoice'
  | 'invoiceEdit'
  | 'newSale'
  | 'newPrescription';

/**
 * Where ⌘K's clinic rows go (KICKOFF §6.0 Command menu; D24, D19 / D26) — and
 * the rooms' row actions that open another room's drawer (the Patients row's
 * New invoice, Collect and Edit, §6.5): each route's full path,
 * `organizationSlug` its first param — navigated the way the nav's
 * `AppNavEntry.to` is. A route with a builder (`src/lib/routes`) takes its
 * path from it; the others land with later ledger rows, and until one does a
 * row lands on the org's not-found route (the role home and a "Page not
 * found" toast):
 *
 * | Target           | Route                          | Lands with                     |
 * | ---------------- | ------------------------------ | ------------------------------ |
 * | `newLead`        | `/leads/create`                | live (L-33; the form L-35)     |
 * | `newAppointment` | `/appointments/create`         | live (L-36; the form L-38)     |
 * | `newPatient`     | `/patients/create`             | live (L-32; the drawer L-32b)  |
 * | `newReceipt`     | `/payments/receive`            | live (L-39; the drawer L-39b)  |
 * | `paymentEdit`    | `/payments/$paymentId/edit`    | live (the file's Payments)     |
 * | `newInvoice`     | `/invoices/create`             | live (L-40)                    |
 * | `openTasks`      | `/tasks`                       | live                           |
 * | `patient`        | `/patients/$patientId`         | live (L-42; lands on Overview) |
 * | `patientEdit`    | `/patients/$patientId/edit`    | live (L-42; the drawer L-32b)  |
 * | `lead`           | `/leads/$leadId`               | live (L-33; the drawer L-34b)  |
 * | `invoice`        | `/invoices/$invoiceId`         | live (L-40; the preview)       |
 * | `invoiceEdit`    | `/invoices/$invoiceId/edit`    | live (L-40; the file's Invoices) |
 * | `newSale`        | `/medical/sales/create`        | live (L-50c; Invoice drawer)   |
 * | `newPrescription`| `/patients/$patientId/prescriptions/create` | live (feat-prescription-composer; the Rx drawer) |
 *
 * Plain strings on purpose: a literal no registered route has yet would not
 * type-check as a `to`. When a row adds a route's builder, it swaps its
 * string here for the builder's path.
 */
export const APP_COMMAND_TARGETS: Readonly<Record<AppCommandTarget, string>> = {
  // A builder's `to` is the route's path; the slug and id ride in its params.
  newLead: organizationLeadCreate('').to,
  newAppointment: organizationAppointmentCreate('').to,
  newPatient: organizationPatientCreate('').to,
  newReceipt: organizationPaymentReceive('').to,
  paymentEdit: organizationPaymentEdit('', '').to,
  newInvoice: organizationInvoiceCreate('').to,
  openTasks: APP_SECTION_ROUTES.tasks,
  patient: organizationPatient('', '').to,
  patientEdit: organizationPatientEdit('', '').to,
  lead: organizationLead('', '').to,
  invoice: organizationInvoice('', '').to,
  invoiceEdit: organizationInvoiceEdit('', '').to,
  newSale: organizationMedicalCreate('', 'sales').to,
  newPrescription: organizationPrescriptionCreate('', '').to,
};

/** The record param of a record target's route. */
const RECORD_PARAM: Readonly<Partial<Record<AppCommandTarget, string>>> = {
  patient: 'patientId',
  patientEdit: 'patientId',
  lead: 'leadId',
  invoice: 'invoiceId',
  invoiceEdit: 'invoiceId',
  paymentEdit: 'paymentId',
  newPrescription: 'patientId',
};

/**
 * The drawers that keep the page they open from behind them through `from`
 * (KICKOFF §4: `/invoices/*`, `/payments/receive`, an entry's
 * `/payments/$paymentId/edit`, `/appointments/create`, `/medical/sales/create`, and
 * `/patients/$patientId/edit` from the Patients list);
 * the others open over their own room.
 */
const KEEPS_REFERRER: ReadonlySet<AppCommandTarget> = new Set([
  'newAppointment',
  'newReceipt',
  'paymentEdit',
  'newInvoice',
  'invoice',
  'invoiceEdit',
  'newSale',
  'patientEdit',
]);

/** A ⌘K navigation: a `to` with its params and search, as `navigate()` takes it. */
export interface AppCommandNavigation {
  to: string;
  params: Record<string, string>;
  search?: Record<string, string>;
}

/**
 * The navigation to a target: its route, the org slug and record id as params,
 * `from` when the target keeps its referrer and the page it opens from is an
 * allowed one (`referrerFromPath`), and any other search the row adds (the
 * patient file's `activity`).
 */
export function appCommandNavigation(
  target: AppCommandTarget,
  context: {
    organizationSlug: string;
    recordId?: string;
    referrer?: string | null;
    search?: Record<string, string>;
  },
): AppCommandNavigation {
  const param = RECORD_PARAM[target];
  const search = {
    ...context.search,
    ...(KEEPS_REFERRER.has(target) && context.referrer ? { from: context.referrer } : {}),
  };
  return {
    to: APP_COMMAND_TARGETS[target],
    params: {
      organizationSlug: context.organizationSlug,
      ...(param && context.recordId ? { [param]: context.recordId } : {}),
    },
    ...(Object.keys(search).length > 0 ? { search } : {}),
  };
}
