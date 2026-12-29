import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { fetchMedicine, medicineQueryKeys } from '@/shared/api/app/medicines-api.ts';
import {
  INVOICE_DRAWER_KEYS,
  INVOICE_DRAWER_NS,
} from '@/shared/components/InvoiceDrawer/invoice-drawer.constants.ts';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import {
  apiErrorReason,
  isClientRefusal,
  isEarlierSaveLanded,
  isNotFound,
  isOutcomeUnknown,
  isRecordChanged,
} from '@/shared/errors/HttpError.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { MEDICINE_WRITE_KEYS } from '@/shared/hooks/useMedicines/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

import { useReturnExpiringStock } from '../../../shared/hooks/useMedicalFlows/index.ts';
import type { SupplierCreditRow } from '../../../shared/medical-contracts.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';
import {
  batchStillInStock,
  type ExpiringReturnFormValues,
  type ReturningBatch,
  returnInputOf,
  type ReturnQuote,
  type ReturnSupplier,
  unitsWithin,
} from './expiring-return.ts';

const K = MEDICAL_DRAWER_KEYS.expiring;

/** How a read of the medicine goes on when it fails or finds nothing left to return. */
interface ReadAgainOptions {
  /** A failed read is not worth a second toast: a refusal has just said its own. */
  quiet: boolean;
  /** The refusal already said the stock or the medicine is gone. */
  goneSaid: boolean;
}

/**
 * The medicine the drawer prices from, and its fresh copy after a refusal: the picked supplier
 * and a typed price stay, the units shrink to what the batch still holds. An empty batch or a
 * deleted medicine closes the drawer and says why; an answer that comes after the drawer closed,
 * or after another save began, changes nothing.
 */
export function useReturningBatch({
  opened,
  form,
  onClose,
}: {
  opened: ReturningBatch;
  form: UseFormReturn<ExpiringReturnFormValues>;
  onClose: () => void;
}) {
  const { t } = useTranslation([MEDICAL_DRAWERS_NS, ERRORS_NS, INVOICE_DRAWER_NS]);
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const [returning, setReturning] = useState(opened);
  /** What the form shows by itself: anything else in it was picked or typed. */
  const [start, setStart] = useState<
    Pick<ExpiringReturnFormValues, 'supplierId' | 'qty'>
  >({ supplierId: null, qty: opened.batch.qty });
  const mounted = useRef(true);
  /** Counts the saves sent, so a read asked for before one is dropped. */
  const saves = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const readAgain = async (
    shownSupplierId: string | null,
    { quiet, goneSaid }: ReadAgainOptions,
  ) => {
    const asked = saves.current;
    const late = () => !mounted.current || asked !== saves.current;
    const { medicine, batch } = opened;
    try {
      const fresh = await readNow(queryClient, {
        queryKey: medicineQueryKeys.detail(organizationId, medicine.id),
        queryFn: () => fetchMedicine(medicine.id),
        staleTime: 0,
      });
      if (late()) return;
      const left = batchStillInStock(fresh, batch.id);
      if (!left) {
        if (!goneSaid) {
          const name = `${fresh.name} · ${batch.batchNo}`;
          notify.info(
            t(INVOICE_DRAWER_KEYS.errors.stock, {
              ns: INVOICE_DRAWER_NS,
              count: 0,
              name,
            }),
          );
        }
        onClose();
        return;
      }
      // The supplier on screen stays, even when another one is the cheapest by now.
      const before = form.getValues();
      const qty = unitsWithin(before.qty, left);
      form.setValue('supplierId', before.supplierId ?? shownSupplierId);
      form.setValue('qty', qty);
      setStart({
        supplierId: before.supplierId === null ? shownSupplierId : start.supplierId,
        qty: before.qty === start.qty ? qty : left.qty,
      });
      setReturning({ medicine: fresh, batch: left });
    } catch (error) {
      if (late()) return;
      if (isNotFound(error)) {
        if (!goneSaid) {
          const record = t(MEDICAL_DRAWER_KEYS.records.medicine);
          notify.info(t(ERRORS_KEYS.route.recordNotFound, { ns: ERRORS_NS, record }));
        }
        onClose();
      } else if (!quiet) {
        notifyError(error);
      }
    }
  };

  return {
    returning,
    start,
    readAgain,
    saveBegins: () => {
      saves.current += 1;
    },
  };
}

/** Whether a refusal has itself told that there is nothing left to return. */
const saysGone = (error: unknown) =>
  isNotFound(error) || apiErrorReason(error) === 'not_enough_stock';

/**
 * "Return & take credit" on the shared drawer save: a supplier and, when nothing else has one, a
 * pack's price are asked first. The save carries the credit on screen; when the price or the
 * batch changed meanwhile (`409 record_changed`) the toast offers "Reload". Any other refusal
 * reads the medicine again at once, so the form shows what can still go back, and every failure
 * refreshes the room's lists.
 */
export function useExpiringReturnSave({
  form,
  source,
  supplier,
  quote,
  onField,
  onClose,
}: {
  form: UseFormReturn<ExpiringReturnFormValues>;
  source: ReturnType<typeof useReturningBatch>;
  supplier: ReturnSupplier | null;
  quote: ReturnQuote;
  /** Put the cursor in a field the save stopped on. */
  onField: (field: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  const queryClient = useQueryClient();
  const { returning, readAgain, saveBegins } = source;
  const shownSupplierId = supplier?.id ?? null;
  const returnStock = useReturnExpiringStock({
    oneRecord: true,
    notifyOnError: false,
    successMessage: (result) =>
      t(K.saved, {
        count: result.qty,
        amount: formatRupees(result.amount),
        supplier: result.supplierName,
      }),
  });

  const catchUpAfter = (error: unknown) => {
    // A stale save waits for "Reload"; the lists are read again when the drawer closes.
    if (isRecordChanged(error)) return;
    for (const queryKey of MEDICINE_WRITE_KEYS) {
      void queryClient.invalidateQueries({ queryKey });
    }
    // The save may have landed: the form stays as sent, for Retry to send the same.
    if (
      !isClientRefusal(error) ||
      isOutcomeUnknown(error) ||
      isEarlierSaveLanded(error)
    ) {
      return;
    }
    void readAgain(shownSupplierId, { quiet: true, goneSaid: saysGone(error) });
  };

  return useDrawerSave<ExpiringReturnFormValues, SupplierCreditRow>({
    form,
    fieldOrder: ['supplierId', 'packPrice', 'qty'],
    serverFields: { packRate: 'packPrice', quantity: 'qty' },
    toastId: 'expiring-return-save-failed',
    onStale: () => void readAgain(shownSupplierId, { quiet: false, goneSaid: false }),
    check: () => {
      if (!supplier) {
        return {
          fields: ['supplierId'],
          message: t(MEDICAL_DRAWER_KEYS.purchaseOrder.pickSupplier),
        };
      }
      // A price too small to give one unit a paisa is no price either.
      return quote.asksPrice && quote.creditPaise <= 0
        ? { fields: ['packPrice'], message: t(K.enterPackPrice) }
        : null;
    },
    onField,
    write: async () => {
      saveBegins();
      try {
        return await returnStock.mutateAsync(
          returnInputOf(returning, shownSupplierId ?? '', form.getValues('qty'), quote),
        );
      } catch (error) {
        catchUpAfter(error);
        throw error;
      }
    },
    onDone: onClose,
  });
}
