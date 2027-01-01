/** The Invoices section's own words (the patient file's namespace), beside the section table's shared ones. */
export const INVOICES_KEYS = {
  /** A folded row's Paid / due (bug 200): "₹1,000 paid · ₹3,130 due". */
  paidDue: 'tables.invoices.paidDue',
  /** "₹4,800 paid · nothing due". */
  paidNothingDue: 'tables.invoices.paidNothingDue',
  /** Nothing paid yet (bug 200): "₹4,130 due" — never "₹0 paid". */
  paidNone: 'tables.invoices.paidNone',
  /** A bill with a refund (bug 197): "₹2,000 paid · ₹1,000 refunded · ₹2,000 due". */
  paidRefundedDue: 'tables.invoices.paidRefundedDue',
  /** "₹700 paid · ₹300 refunded · nothing due". */
  paidRefundedNothingDue: 'tables.invoices.paidRefundedNothingDue',
  /** None of the money kept — the folded row's and the cell's caption: "₹300 refunded · ₹200 due". */
  refundedDue: 'tables.invoices.refundedDue',
  /** "₹5,500 refunded · nothing due". */
  refundedNothingDue: 'tables.invoices.refundedNothingDue',
} as const;
