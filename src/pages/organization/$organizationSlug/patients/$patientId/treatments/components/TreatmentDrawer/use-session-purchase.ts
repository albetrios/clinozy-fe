import { useEffect, useRef } from 'react';
import type { UseFormReturn } from 'react-hook-form';

import {
  canSpendSession,
  type PatientPackageRow,
} from '@/shared/api/app/patient-packages-contracts.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';

import {
  offeringToKeep,
  purchaseFor,
  type TreatmentFormValues,
} from './treatment-form.ts';

/** Options of {@link useSessionPurchase}. */
interface SessionPurchaseOptions {
  form: UseFormReturn<TreatmentFormValues>;
  values: TreatmentFormValues;
  /** A saved session is open: what it spent is the server's. */
  editing: boolean;
  /** The patient's done sessions, newest first. */
  sessions: readonly TreatmentRecord[];
  packages: readonly PatientPackageRow[];
  /** The read of the purchases answered. */
  packagesRead: boolean;
  /** The ids of every offering the clinic sells now; null when the read failed. */
  sold: ReadonlySet<string> | null;
}

/**
 * Keeps a new session on a purchase that can pay for it while the drawer is open: one the server
 * no longer lets a session spend (used up meanwhile, read again after its refusal) leaves the form
 * with its chip — for the next one of the same treatment, if any — and one is picked when a failed
 * read answers at last.
 *
 * @returns What the save does with the purchases it reads first (`useTreatmentSave`) while they
 * could not be read and none pays for the session; undefined otherwise — one the person cleared
 * from an earlier copy stays cleared.
 */
export function useSessionPurchase({
  form,
  values,
  editing,
  sessions,
  packages,
  packagesRead,
  sold,
}: SessionPurchaseOptions):
  ((purchases: readonly PatientPackageRow[]) => void) | undefined {
  const { packageId, offeringId, name } = values;
  const settle = (purchases: readonly PatientPackageRow[]) => {
    const current = form.getValues();
    const purchase = purchaseFor(current, { sessions, purchases });
    form.setValue('packageId', purchase?.id ?? null);
    form.setValue('offeringId', offeringToKeep(current.offeringId, { sold, purchase }));
    const { filled } = current;
    if (filled && filled.offeringId === current.offeringId) {
      form.setValue('filled', { ...filled, packageId: purchase?.id ?? null });
    }
  };

  // Answered at least once: a refresh that fails keeps the copy, and what the person cleared.
  const wasUnread = useRef(!packagesRead);
  useEffect(() => {
    const answered = wasUnread.current && packagesRead;
    wasUnread.current = wasUnread.current && !packagesRead;
    if (editing) return;
    const held = packages.some((row) => row.id === packageId && canSpendSession(row));
    if (packageId ? held : !answered) return;
    settle(packages);
  });

  const unknown =
    !(editing || packagesRead || packageId) &&
    offeringId !== null &&
    purchaseFor({ offeringId, name }, { sessions, purchases: packages }) === null;
  return unknown ? settle : undefined;
}
