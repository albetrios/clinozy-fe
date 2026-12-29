import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import type { MedicineRow } from '@/shared/api/app/medicines-contracts.ts';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import {
  isClientRefusal,
  isNotFound,
  isOutcomeUnknown,
} from '@/shared/errors/HttpError.ts';
import { resetFormInPlace } from '@/shared/hooks/useEditingRecord/index.ts';
import { useMedicineCatalogue } from '@/shared/hooks/useMedicines/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

import { fetchPurchaseOrder, medicalQueryKeys } from '../../../shared/medical-api.ts';
import type { PurchaseOrderRow } from '../../../shared/medical-contracts.ts';
import {
  medicineMrpPrefills,
  receiveFormOf,
  type ReceiveFormValues,
  reloadedForm,
  withMedicineMrps,
} from './receive-form.ts';

/** A medicine's MRP by its id, from the catalogue; none while that is not read. */
function mrpLookup(catalogue: readonly Pick<MedicineRow, 'id' | 'mrp'>[] = []) {
  const mrps = new Map(catalogue.map((medicine) => [medicine.id, medicine.mrp]));
  return (medicineId: string) => mrps.get(medicineId);
}

/**
 * Receive goods' form and the order it is on. The order is the one the drawer opened with until
 * "Reload": a newer copy read behind the form never moves under what is typed. `reload` reads the
 * order again and puts it under the form, keeping what was typed ({@link reloadedForm}); an order
 * received or cancelled meanwhile is the page's to show, from the same read. `noteRefusal` reads
 * the room again after a refused save, so the drawer never opens again on the refused copy.
 *
 * @param toastId The drawer's failure toast: a Reload that fails takes its place.
 */
export function useReceiveForm(opened: PurchaseOrderRow, toastId: string) {
  const { t } = useTranslation(ERRORS_NS);
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const [order, setOrder] = useState(opened);
  const form = useForm<ReceiveFormValues>({ defaultValues: receiveFormOf(opened) });
  // The form as the order filled it: a cell that differs is one the user changed.
  const filled = useRef(receiveFormOf(opened));
  const reloading = useRef(false);
  const mounted = useRef(true);
  /** The `updatedAt` of the order last refused. */
  const refused = useRef<string | null>(null);
  const catalogue = useMedicineCatalogue().data;
  const orderId = opened.id;

  // An ordered line without an MRP starts at its medicine's once the catalogue is read (F5);
  // a cell the user already touched keeps what they typed.
  useEffect(() => {
    if (!catalogue) return;
    const mrpOf = mrpLookup(catalogue);
    filled.current = withMedicineMrps(filled.current, mrpOf);
    const prefills = medicineMrpPrefills(form.getValues('lines'), mrpOf);
    for (const { index, mrp } of prefills) {
      if (form.getFieldState(`lines.${index}.mrp`).isDirty) continue;
      // The cell's own start, not an edit: leaving after it asks nothing.
      form.resetField(`lines.${index}.mrp`, { defaultValue: mrp });
    }
  }, [catalogue, order, form]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (refused.current === null) return;
      // Closed before the refused order was read again: the next opening waits for that read
      // instead of starting on the old copy. A cancelled order stays "not found".
      const query = queryClient.getQueryCache().find<PurchaseOrderRow>({
        queryKey: medicalQueryKeys.purchaseOrder(organizationId, orderId),
        exact: true,
      });
      const isOld = query?.state.data?.updatedAt === refused.current;
      if (isOld && !isNotFound(query.state.error)) query.reset();
    };
  }, [queryClient, organizationId, orderId]);

  const noteRefusal = (error: unknown) => {
    if (!isClientRefusal(error) || isOutcomeUnknown(error)) return;
    refused.current = order.updatedAt;
    void queryClient.invalidateQueries({
      queryKey: medicalQueryKeys.organization(organizationId),
    });
  };

  // A toast's "Reload" works on the drawer as it is now, not as it was when the save failed.
  const latestRead = useRef<() => Promise<void>>(async () => undefined);
  const reload = () => void latestRead.current();
  const readAgain = async () => {
    if (reloading.current || !mounted.current) return;
    reloading.current = true;
    notify.dismiss(toastId);
    try {
      const next = await readNow(queryClient, {
        queryKey: medicalQueryKeys.purchaseOrder(organizationId, orderId),
        queryFn: () => fetchPurchaseOrder(orderId),
        staleTime: 0,
      });
      // Received meanwhile: the page shows its view.
      if (!mounted.current || next.stage !== 'ordered') return;
      const fresh = withMedicineMrps(receiveFormOf(next), mrpLookup(catalogue));
      // A copy: the reset below writes through the form's own rows.
      const current = structuredClone(form.getValues());
      const values = reloadedForm(current, filled.current, fresh);
      filled.current = fresh;
      setOrder(next);
      // What the order filled is the start; what was typed over it stays "changed".
      resetFormInPlace(form, structuredClone(fresh));
      resetFormInPlace(form, values, { keepDefaultValues: true });
    } catch (error) {
      // Cancelled meanwhile: the page says it is not found.
      if (!mounted.current || isNotFound(error)) return;
      notifyError(error, {
        id: toastId,
        action: { label: t(ERRORS_KEYS.api.reload), onClick: reload },
      });
    } finally {
      reloading.current = false;
    }
  };
  useLayoutEffect(() => {
    latestRead.current = readAgain;
  });

  return { form, order, reload, noteRefusal };
}
