import { useTranslation } from 'react-i18next';

import {
  INVOICE_DRAWER_KEYS,
  INVOICE_DRAWER_NS,
  INVOICE_DRAWER_TEST_ID,
  INVOICE_DRAWER_TEST_IDS,
  InvoiceDrawer,
  invoiceSheet,
} from '@/shared/components/InvoiceDrawer/index.ts';
import { PrintPreview } from '@/shared/components/PrintPreview/index.ts';
import { RecordDrawerPending } from '@/shared/components/RecordDrawer/index.ts';

import { useInvoicesDialogRoute } from './hooks/useInvoicesDialogRoute/index.ts';

/** The item rows the drawer will need: the 840px it opens at, so the width does not jump. */
const CONTENT_PROFILE = { fieldCount: 9, hasItems: true } as const;

/**
 * The invoices island (KICKOFF §4, §6.9; `S:92–94`): it has no page of its own — its routes
 * are dialogs over a referrer, the Payments ledger standing behind them (`routeTree.tsx` renders
 * the ledger beside this host, and the ledger's outlet holds the dialog routes, which render
 * nothing). It reads the URL and opens New invoice (`create/`, on `?type=&patient=`, a visit's
 * sessions on `?appointment=`, or a copy of a saved invoice on `?copyOf=`), an invoice's preview with Print (`$invoiceId/`) or Edit
 * invoice (`$invoiceId/edit/`) — each on clinozy-be's invoice as read once (`GET
 * /app/invoices/:id` with its ledger entries and the sheet's clinic and branch), the skeleton
 * while it loads and why, with "Try again", when it cannot be read — the invoice a copy starts
 * from too; closing goes back to `from` — the room that opened
 * it — else to the ledger. After a save the page behind stays (D28).
 */
export function InvoicesLayout() {
  const { t } = useTranslation(INVOICE_DRAWER_NS);
  const { dialog, close } = useInvoicesDialogRoute();

  if (dialog.kind === 'create') {
    return (
      <InvoiceDrawer
        mode="create"
        open
        prefill={{
          type: dialog.prefill.type,
          patientId: dialog.prefill.patient ?? null,
          appointmentId: dialog.prefill.appointment ?? null,
          copyOf: dialog.source,
        }}
        onClose={close}
        onCreated={close}
      />
    );
  }
  if (dialog.kind === 'none') return null;
  // On its way, or not read: the drawer's shell over the skeleton, or why with "Try again".
  if (dialog.kind === 'copy' || !dialog.detail) {
    const record = t(INVOICE_DRAWER_KEYS.record);
    return (
      <RecordDrawerPending
        open
        onClose={close}
        title={record}
        recordLabel={record}
        content={CONTENT_PROFILE}
        failure={dialog.failure}
        testId={INVOICE_DRAWER_TEST_ID}
      />
    );
  }
  if (dialog.kind === 'edit') {
    return (
      <InvoiceDrawer
        mode="edit"
        open
        detail={dialog.detail}
        onClose={close}
        onSaved={close}
        onDeleted={close}
      />
    );
  }
  const { invoice } = dialog.detail;
  return (
    <PrintPreview
      title={t(INVOICE_DRAWER_KEYS.previewTitle[invoice.type], { seq: invoice.seq })}
      sheet={invoiceSheet(dialog.detail)}
      onClose={close}
      testId={INVOICE_DRAWER_TEST_IDS.preview}
    />
  );
}
