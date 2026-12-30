import { api } from '@/core/http/api.ts';
import { isOwnBranchesOnly } from '@/core/http/pagination.ts';

/** A person's list that a member of some branches reads only in part. */
export type OwnBranchesList =
  /** The person's bookings, by their contact. */
  | { list: 'appointments'; contactId: string }
  /** The patient's ledger entries. */
  | { list: 'payments'; patientId: string }
  /** The patient's invoices. */
  | { list: 'invoices'; patientId: string };

/** TanStack Query keys for {@link fetchOwnBranchesOnly}, by the list asked about. */
export const ownBranchesQueryKeys = {
  of: (organizationId: string | null, asked: OwnBranchesList | null) =>
    ['app', 'own-branches-only', organizationId, asked] as const,
};

/**
 * Whether the list is over the reader's branches only (`meta.covers_every_branch`) — one row of
 * the list itself, asked when it came back empty, or for the next booking, whose own read
 * (`GET /app/contacts/:contact_id/preview`) does not say.
 */
export async function fetchOwnBranchesOnly(asked: OwnBranchesList): Promise<boolean> {
  if (asked.list === 'appointments') {
    const query = { contact_id: asked.contactId, limit: 1 };
    return isOwnBranchesOnly((await api.get('/app/appointments', { query })).meta);
  }
  const query = { patient_id: asked.patientId, limit: 1 };
  const response =
    asked.list === 'payments'
      ? await api.get('/app/payments', { query })
      : await api.get('/app/invoices', { query });
  return isOwnBranchesOnly(response.meta);
}
