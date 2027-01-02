import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/** The Invoices section reads the patient file's namespace, as its section table does. */
export const INVOICES_NS = I18N_NAMESPACES.patientFile;

/** The Invoices section's own words, beside the section table's shared ones. */
export const INVOICES_KEYS = {
  /** A folded row's Paid / due (bug 200), what is due first so a cut line keeps it: "₹3,130 due · ₹1,000 paid". */
  paidDue: 'tables.invoices.paidDue',
  /** "₹4,800 paid · nothing due". */
  paidNothingDue: 'tables.invoices.paidNothingDue',
  /** Nothing paid yet (bug 200): "₹4,130 due" — never "₹0 paid". */
  paidNone: 'tables.invoices.paidNone',
  /** A bill with a refund that still owes (bug 197), due first: "₹2,000 due · ₹2,000 paid · ₹1,000 refunded". */
  paidRefundedDue: 'tables.invoices.paidRefundedDue',
  /** "₹700 paid · ₹300 refunded · nothing due". */
  paidRefundedNothingDue: 'tables.invoices.paidRefundedNothingDue',
  /** None of the money kept — the folded row's and the cell's caption: "₹300 refunded · ₹200 due". */
  refundedDue: 'tables.invoices.refundedDue',
  /** "₹5,500 refunded · nothing due". */
  refundedNothingDue: 'tables.invoices.refundedNothingDue',
} as const;
