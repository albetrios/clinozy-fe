import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/**
 * The leads hooks' toasts live in the room's own namespace: only the Leads
 * room fires them (its drawers and rows), and that namespace loads with its
 * route. A caller elsewhere passes its own `successMessage`.
 */
export const LEAD_TOASTS_NS = I18N_NAMESPACES.leads;

/** The toasts the leads writes raise, verbatim from KICKOFF §6.3. */
export const LEAD_TOASTS_KEYS = {
  /** "Lead #2386 created". */
  created: 'toasts.created',
  /** A save that kept the status. */
  saved: 'toasts.saved',
  /** "Rhea Shah → Follow-up". */
  statusChanged: 'toasts.statusChanged',
  /** "Rhea Shah → Follow-up · Tomorrow 11:00 am" — a move that sets the follow-up time (D25). */
  movedAt: 'toasts.movedAt',
  /** A claim from the row, or a take-over. */
  claimed: 'toasts.claimed',
  /** A claim of a lead nobody held. */
  claimedUnowned: 'toasts.claimedUnowned',
  released: 'toasts.released',
  /** "Open #48" — a refused Reopen's way to the person's open lead (bug 175). */
  openLead: 'toasts.openLead',
  /** "Open" — the same button when the refusal carries no number. */
  open: 'newLead.toasts.open',
  /** "<name> is now assigned" — the new owner has a notification of their own. */
  assigned: 'toasts.assigned',
} as const;
