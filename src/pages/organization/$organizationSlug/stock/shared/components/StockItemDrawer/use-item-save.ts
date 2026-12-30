import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { apiErrorReason, notifyError } from '@/shared/errors/errorHandler.ts';
import type { HttpError } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { useStockWords } from '../../hooks/useStockWords/index.ts';
import { fetchStockItem, stockQueryKeys } from '../../stock-api.ts';
import type { StockItemRow } from '../../stock-contracts.ts';
import { STOCK_DRAWER_KEYS, STOCK_DRAWERS_NS } from '../../stock-drawers.constants.ts';
import type { StockItemFormValues } from './stock-item-form.ts';

/*
 * What the item drawers do with clinozy-be's answers to a save: a field the
 * API names goes on the field the form calls it, a name already taken goes on
 * Name, and a save over someone else's (`409 record_changed`) reads the item
 * again.
 */

/**
 * The API's item fields (as the shared mapper camel-cases them) by the form's
 * names: `size_per_unit` is "Contents per …", `opening_quantity` — and an
 * edit's `counted_quantity` — is In stock.
 */
export const ITEM_SERVER_FIELDS: Readonly<Record<string, keyof StockItemFormValues>> = {
  sizePerUnit: 'contents',
  measureUnit: 'measure',
  minQuantity: 'minQty',
  maxQuantity: 'maxQty',
  usagePerWeek: 'usage',
  stockVendorId: 'vendorId',
  openingQuantity: 'inStock',
  countedQuantity: 'inStock',
};

/** What a refusal told of an item's stock, and whether In stock was counted against it since. */
interface ToldStock {
  now: StockItemRow;
  /** The stock In stock was typed against before. */
  seenMilli: number;
  counted: boolean;
}

/**
 * A refused item save (`409`): a name another item has (`record_already_exists`, any case) goes on
 * Name with the room's words. An In stock typed against a stock that moved since (`stock_changed`)
 * reads the item and says on In stock what it is now — everything typed stays, and no save goes
 * through until In stock is typed again or confirmed. Any other refusal is the server's.
 *
 * @returns The conflict handler, and what the person was told of the stock, once there is any.
 */
export function useItemConflict(
  form: UseFormReturn<StockItemFormValues>,
  item: StockItemRow | null,
  openField: (field: 'name' | 'inStock') => void,
) {
  const { t } = useTranslation(STOCK_DRAWERS_NS);
  const words = useStockWords();
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const [told, setTold] = useState<ToldStock>();
  const stockNow = (now: StockItemRow) =>
    t(STOCK_DRAWER_KEYS.movement.stockChanged, {
      quantity: words.quantity(now, now.qtyMilli),
    });
  const say = (field: 'name' | 'inStock', message: string) => {
    form.setError(field, { type: 'server', message });
    openField(field);
    notify.error(message);
  };
  const onConflict = (error: HttpError) => {
    const reason = apiErrorReason(error);
    if (reason === 'record_already_exists') {
      say('name', t(STOCK_DRAWER_KEYS.item.nameTaken));
    } else if (reason === 'stock_changed' && item) {
      void readNow(queryClient, { ...readStockItem(item, organizationId), staleTime: 0 })
        .then((now) => {
          setTold((last) => ({
            now,
            seenMilli: (last?.now ?? item).qtyMilli,
            counted: false,
          }));
          say('inStock', stockNow(now));
        })
        .catch(() => notifyError(error));
    } else {
      notifyError(error);
    }
  };
  return {
    onConflict,
    told,
    /** In stock was typed again or confirmed: it counts against the stock now. */
    countNow: () => {
      setTold((last) => last && { ...last, counted: true });
      form.clearErrors('inStock');
    },
    /** What holds a save: an In stock not looked at since its stock moved. */
    uncounted: told && !told.counted ? stockNow(told.now) : null,
    forgetTold: () => setTold(undefined),
  };
}

/**
 * The item an Edit item drawer saves against, read again — a save refused as stale (`409
 * record_changed`, the toast's "Reload") starts the form over on what was saved.
 */
export const readStockItem = (item: StockItemRow, organizationId: string | null) => ({
  queryKey: stockQueryKeys.item(organizationId, item.id),
  queryFn: () => fetchStockItem(item.id),
});
