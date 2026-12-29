import { paiseOfRupees } from '@/lib/number-text.ts';
import type { OfferingCategory, Tone } from '@/shared/api/app/app-schema.ts';
import {
  type MedicineForm,
  medicineForm,
  type MedicineRow,
  saleUnitPaise,
} from '@/shared/api/app/medicines-contracts.ts';
import type {
  OfferingRecord,
  OfferRecord,
} from '@/shared/api/app/offerings-contracts.ts';
import { effectivePrice } from '@/shared/api/app/offerings-pricing.ts';
import type { QuickLineSearchable } from '@/shared/components/QuickLine/index.ts';

import type { InvoiceLineForm } from './invoice-form.ts';

/*
 * What the Invoice drawer can bill (KICKOFF §6.9 Items): a clinic or consultation invoice the
 * clinic's offerings of its type — active and sold at its branch, Consultation's alone for a
 * consultation invoice — each listed at the price the Offerings room shows as "Billed today"
 * (the line itself is priced by the server); a Medical sale clinozy-be's medicines at MRP with
 * GST included (D45), their stock and the near-expiry discount (Q-M3) — a guide: the server
 * prices the sale from the batches it draws. Each entry knows the line a pick
 * fills, its Browse group and its sessions.
 */

/** One thing the drawer can bill. */
export interface InvoiceCatalogItem extends QuickLineSearchable {
  /** The offering's or the medicine's id. */
  key: string;
  kind: 'offering' | 'medicine';
  /** Browse's group: an offering's category, a medicine's form. */
  group: OfferingCategory | MedicineForm;
  /** What picking it fills on a row. */
  line: Pick<
    InvoiceLineForm,
    'offeringId' | 'medicineId' | 'name' | 'rate' | 'gstPct' | 'discountPct'
  >;
  /** The price the list shows, in paise: the offering's "Billed today", or the MRP. */
  price: number;
  /** Sessions a unit covers — a package's, plus a live extra-sessions offer's. */
  sessions: number;
  /** A medicine's units that can be sold; null for an offering. */
  stock: number | null;
  /** A medicine's expired units, never sold; 0 for an offering. */
  expired: number;
  /** A medicine's near-expiry discount and the units it is for, drawn first; null without one. */
  nearExpiry: { pct: number; units: number } | null;
  /** A medicine's loose units per pack (1 sells whole packs); 1 for an offering. */
  unitsPerPack: number;
  /** The live price offer the list names ("Navratri glow"), if any. */
  promo: string | null;
  /** The offering's category, or the medicine's composition — the sub line's words. */
  detail: string | null;
  /** The offering's own tone — its Package preset's chip. */
  tone: Tone | null;
}

/**
 * One offering as the drawer lists it: the price billed today at the branch, as the Offerings
 * room works it out from the live offers — a guide; the line's rate is the server's preview.
 */
export function offeringCatalogItem(
  offering: OfferingRecord,
  branchId: string | null,
  offers: readonly OfferRecord[],
): InvoiceCatalogItem {
  const billed = effectivePrice(offering, branchId, offers);
  return {
    key: offering.id,
    kind: 'offering',
    label: offering.name,
    keywords: [offering.category, ...offering.searchTerms].join(' '),
    group: offering.category,
    line: {
      offeringId: offering.id,
      medicineId: null,
      name: offering.name,
      rate: 0,
      gstPct: 0,
      discountPct: 0,
    },
    price: paiseOfRupees(billed.final),
    sessions: offering.sessions + billed.extraSessions,
    stock: null,
    expired: 0,
    nearExpiry: null,
    unitsPerPack: 1,
    promo: billed.priceOffer?.name ?? null,
    detail: offering.category,
    tone: offering.tone,
  };
}

/**
 * One medicine as a sale bills it (D45, Q-M3): a unit's price — the MRP of the batch drawn first,
 * over the units a pack holds, rounded down (change-pharmacy-record-fields D2, D6; the server
 * prices the line itself) — GST 0% on top, the near-expiry discount with the units it is for, and
 * the units that can be sold beside the expired ones.
 */
export function medicineCatalogItem(medicine: MedicineRow): InvoiceCatalogItem {
  const mrp = saleUnitPaise(medicine);
  const { sellable, expired, nearExpiry } = medicine.stockParts;
  return {
    key: medicine.id,
    kind: 'medicine',
    label: medicine.name,
    keywords: medicine.composition ?? '',
    group: medicineForm(medicine.name),
    line: {
      offeringId: null,
      medicineId: medicine.id,
      name: medicine.name,
      rate: mrp,
      gstPct: 0,
      discountPct: 0,
    },
    price: mrp,
    sessions: 1,
    stock: sellable,
    expired,
    nearExpiry:
      medicine.nearExpiryDiscountPct > 0 && nearExpiry > 0
        ? { pct: medicine.nearExpiryDiscountPct, units: nearExpiry }
        : null,
    unitsPerPack: Math.max(1, medicine.unitsPerPack),
    promo: null,
    detail: medicine.composition,
    tone: null,
  };
}

/**
 * The discount `qty` units start with after `drawn` were taken: the near-expiry one while every
 * unit is near expiry — a sale draws those first — else none, for a fresh pack is never sold cheap.
 */
function startingDiscount(item: InvoiceCatalogItem, qty: number, drawn = 0): number {
  const { nearExpiry } = item;
  return nearExpiry && drawn + qty <= nearExpiry.units ? nearExpiry.pct : 0;
}

/** A row filled from a catalogue entry, with the quick line's quantity, rate and discount. */
export function lineFromCatalog(
  item: InvoiceCatalogItem,
  values: { qty?: number; rate?: number; discountPct?: number } = {},
): InvoiceLineForm {
  const qty = values.qty ?? 1;
  const autoDiscountPct =
    item.kind === 'medicine' && values.discountPct === undefined
      ? startingDiscount(item, qty)
      : null;
  return {
    ...item.line,
    id: null,
    packSize: null,
    qty,
    rate: values.rate ?? item.line.rate,
    discountPct: values.discountPct ?? autoDiscountPct ?? item.line.discountPct,
    autoDiscountPct,
    description: '',
    batchNo: null,
    suggestionId: null,
    treatmentIds: [],
  };
}

/**
 * The sessions the invoice's package lines buy — "Covers 6 sessions" (H:5068): each line the
 * server priced as more than one session (a package, or an extra-sessions offer), its sessions
 * as the preview counts them.
 */
export function coveredSessions(
  lines: readonly { qty: number; sessionsTotal: number | null }[],
): number {
  return lines.reduce((sum, line) => {
    const sessions = line.sessionsTotal ?? 0;
    return sessions > line.qty ? sum + sessions : sum;
  }, 0);
}

/** A row whose near-expiry discount no longer fits what it draws, and the one that does. */
export interface DiscountChange {
  index: number;
  discountPct: number;
}

/**
 * The rows whose filled discount follows their quantity: each medicine row still at the discount
 * it was filled with, at another one now — its units counted after those of the rows of the same
 * medicine above it. A row someone typed a discount on is left alone.
 */
export function nearExpiryDiscountChanges(
  rows: readonly InvoiceLineForm[],
  byKey: ReadonlyMap<string, InvoiceCatalogItem>,
): DiscountChange[] {
  const drawn = new Map<string, number>();
  return rows.flatMap((row, index) => {
    const item = row.medicineId ? byKey.get(row.medicineId) : undefined;
    if (!item) return [];
    const before = drawn.get(item.key) ?? 0;
    drawn.set(item.key, before + row.qty);
    if (row.autoDiscountPct === null || row.discountPct !== row.autoDiscountPct)
      return [];
    const discountPct = startingDiscount(item, row.qty, before);
    return discountPct === row.discountPct ? [] : [{ index, discountPct }];
  });
}
