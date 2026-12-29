import { attachRecordFile } from '@/shared/api/app/attach-record-file.ts';
import { fetchPayment, updatePayment } from '@/shared/api/app/payments-api.ts';
import type { LedgerRow } from '@/shared/api/app/payments-contracts.ts';

/**
 * File an uploaded bill photo on an entry — the storage key the upload tray confirmed — at its
 * picked place in `attachment_keys` ({@link attachRecordFile}). The server refuses a sixth.
 */
export function attachPaymentFile({
  paymentId,
  key,
  pickedOrder,
}: {
  paymentId: string;
  key: string;
  /** The keys of the files picked together, in the order they were picked. */
  pickedOrder?: readonly string[];
}): Promise<LedgerRow> {
  return attachRecordFile({
    recordId: paymentId,
    keyPrefix: 'payment-file',
    fileKey: key,
    pickedOrder,
    read: () => fetchPayment(paymentId),
    keysOf: (entry) => entry.attachmentKeys,
    write: ({ record, keys, idempotencyKey }) =>
      updatePayment({ record, patch: { attachmentKeys: keys }, idempotencyKey }),
  });
}
