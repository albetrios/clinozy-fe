import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { InvoiceType, OfferingCategory } from '@/shared/api/app/app-schema.ts';
import {
  type OfferingRecord,
  offeringsFor,
} from '@/shared/api/app/offerings-contracts.ts';
import { APP_KEYS } from '@/shared/app/app.constants.ts';
import type { PickerOption } from '@/shared/components/Picker/index.ts';
import {
  type QuickLineStatus,
  quickLineStatusOf,
} from '@/shared/components/QuickLine/index.ts';
import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useMedicineCatalogue } from '@/shared/hooks/useMedicines/index.ts';
import { useMedicineUnits } from '@/shared/hooks/useMedicineUnits/index.ts';
import { useOfferings } from '@/shared/hooks/useOfferings/index.ts';
import { useOffers } from '@/shared/hooks/useOffers/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';

import { INVOICE_DRAWER_KEYS, INVOICE_DRAWER_NS } from './invoice-drawer.constants.ts';
import {
  type InvoiceCatalogItem,
  medicineCatalogItem,
  offeringCatalogItem,
} from './invoice-lines.ts';

const K = INVOICE_DRAWER_KEYS.items;

/** How long the drawer takes the offerings catalogue as fresh — the Offerings room's writes refresh it. */
const CATALOGUE_STALE_MS = 5 * 60_000;

/** What the drawer bills from, for the invoice's type and branch. */
export interface InvoiceCatalog {
  /** The offerings (or medicines) the type lists, in the catalogue's order. */
  items: InvoiceCatalogItem[];
  byKey: ReadonlyMap<string, InvoiceCatalogItem>;
  /** Every offering by id — a saved line's lowest price and tone, listed or not. */
  offerings: ReadonlyMap<string, OfferingRecord>;
  /** Each entry's sub line ("Package · 6 sessions", "8 in stock · Adapalene…") and its price. */
  words: (item: InvoiceCatalogItem) => { sub: string; meta: string };
  /** The row picker's options. */
  options: PickerOption<InvoiceCatalogItem>[];
  /** Whether the list was read: until it is, nothing can be missing from it. */
  status: QuickLineStatus;
  /** Why the items could not be read. */
  failure: LoadFailure | null;
}

/**
 * The Invoice drawer's catalogue (KICKOFF §6.9 Items): a clinic or consultation invoice lists
 * its type's offerings at the branch from clinozy-be's one offerings catalogue (`useOfferings`,
 * the Offerings room's cache entry), each at its "Billed today" with its live offer named
 * (`useOffers`) — never a medicine, which clinozy-be refuses on an invoice (MD28); a Medical
 * sale clinozy-be's medicines at MRP with their stock (`useMedicineCatalogue`, the Medical
 * room's cache entry), read for a sale only.
 */
export function useInvoiceCatalog(
  type: InvoiceType,
  branchId: string | null,
): InvoiceCatalog {
  const { t } = useTranslation(INVOICE_DRAWER_NS);
  const formatPaise = usePaiseFormat();
  const units = useMedicineUnits();
  const medical = type === 'medical';
  const offerings = useOfferings({ enabled: !medical, staleTime: CATALOGUE_STALE_MS });
  const offers = useOffers();
  const medicines = useMedicineCatalogue({ enabled: medical });

  const items = useMemo(() => {
    if (medical) return (medicines.data ?? []).map(medicineCatalogItem);
    return offeringsFor(offerings.data ?? [], type, branchId).map((offering) =>
      offeringCatalogItem(offering, branchId, offers.data ?? []),
    );
  }, [medical, medicines.data, offerings.data, offers.data, type, branchId]);

  const words = (item: InvoiceCatalogItem) => {
    if (item.kind === 'medicine') {
      // A loose-selling medicine reads its stock as packs + loose and its price a unit's (D5, D6)
      const stock = item.stock ?? 0;
      const expired = units.expired(item.expired, item.unitsPerPack);
      // Out for good is "Out of stock"; with expired packs on the shelf, the zero is said beside them
      const inStock =
        stock > 0 || expired
          ? (units.inStock(stock, item.unitsPerPack) ?? t(K.inStock, { count: stock }))
          : t(K.outOfStock);
      const price = formatPaise(item.price);
      return {
        sub: [inStock, expired, units.perPack(item.unitsPerPack), item.detail]
          .filter(Boolean)
          .join(' · '),
        meta: item.unitsPerPack > 1 ? units.unitPrice(price) : price,
      };
    }
    const parts = [
      item.detail ? t(APP_KEYS.offerings.categories[item.group as OfferingCategory]) : '',
      item.sessions > 1 ? t(K.sessions, { count: item.sessions }) : '',
      item.promo ?? '',
    ];
    return { sub: parts.filter(Boolean).join(' · '), meta: formatPaise(item.price) };
  };

  return {
    items,
    byKey: new Map(items.map((item) => [item.key, item])),
    offerings: new Map((offerings.data ?? []).map((offering) => [offering.id, offering])),
    words,
    options: items.map((item) => ({
      key: item.key,
      label: item.label,
      ...words(item),
      keywords: item.keywords ? [item.keywords] : undefined,
      data: item,
    })),
    status: quickLineStatusOf(medical ? medicines : offerings),
    failure: queryFailure(medical ? medicines : offerings),
  };
}
