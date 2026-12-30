import { z } from 'zod';

import type { ApiBody, ApiData } from '@/core/http/api.ts';
import { wireSchema } from '@/core/http/wire-schema.ts';
import { foldDigits } from '@/lib/number-marks.ts';
import { paiseOfRupees } from '@/lib/number-text.ts';

import type { CreatedFilter } from './app-list-filters.ts';
import type { Tone } from './app-schema.ts';
import { appToday } from './app-time.ts';
import {
  expiryDaysLeft,
  type MedicineStockParts,
  medicineStockParts,
} from './medicine-stock.ts';

/*
 * The Medical store's medicines on clinozy-be (`/app/medicines`, api-integration §5.5): the wire
 * as the API answers it, the row every room reads — Medical › Medicines, the medicine drawer and
 * every medicine picker (New sale, the purchase order, the Rx drawer) — and what a client sends.
 * Money is rupees as the API sends it; an expiry month is "MM/YY" on screen and `YYYY-MM` on the
 * wire, converted here and nowhere else. What the server derives — the stock and its level, the
 * nearest expiry, the best rate and the margin, "Needs MRP and composition" — is read, never
 * recomputed. Stock counts units — a pack while `units_per_pack` is 1, the loose strip or tablet
 * above it; every MRP and purchase rate stays a pack's (change-pharmacy-record-fields D5).
 */

// ── Form ──

/** A medicine's Browse group (H:5058): applied on the skin, or taken. */
export type MedicineForm = 'oral' | 'topical';

/** Words only a medicine put on the skin has in its name, whatever else is in it. */
const SKIN =
  /lotion|shampoo|cream|serum|sunscreen|wash|ointment|cleanser|moisturi[sz]er|dusting powder|topical|spf\s?\d|\bspf\b/i;

/** Words a skin medicine shares with one that is swallowed ("Clindac A Gel", "Evion Soft Gel"). */
const SKIN_UNLESS_SWALLOWED =
  /gel(?![a-z])|\bsoap\b|\boil\b|\boint\b|\bfoam\b|\bsolution\b|\bspray\b|\bpaste\b/i;

/** A name that says it is swallowed. */
const SWALLOWED = /\b(?:tabs?|tablets?|caps?|capsules?|soft\s?gels?|oral)\b/i;

/**
 * Topical when the name says it is put on (H:5058), oral otherwise — the group the invoice's
 * and the Rx drawer's Browse files a medicine under, and what decides whether days count its
 * quantity (a tube is not counted by the day).
 */
export function medicineForm(name: string): MedicineForm {
  const onSkin =
    SKIN.test(name) || (SKIN_UNLESS_SWALLOWED.test(name) && !SWALLOWED.test(name));
  return onSkin ? 'topical' : 'oral';
}

// ── Expiry months ──

/** "MM/YY" — an expiry month as the screens show and take it. */
const SCREEN_EXPIRY = /^(0[1-9]|1[0-2])\/(\d{2})$/;

/** "2027-12" → "12/27" — the API's expiry month as the screens show it. */
export function screenExpiryOf(wire: string): string {
  const match = /^\d{2}(\d{2})-(0[1-9]|1[0-2])$/.exec(wire);
  return match ? `${match[2]}/${match[1]}` : wire;
}

/** "12/27" → "2027-12" — a typed expiry month as the API takes it. */
export function wireExpiryOf(screen: string): string {
  const match = SCREEN_EXPIRY.exec(screen);
  return match ? `20${match[2]}-${match[1]}` : screen;
}

/** The years an expiry can name — a pack prints "28" or "2028". */
const EXPIRY_CENTURY = '20';

/** What is typed or pasted for an expiry month: "6/28", "06-2028", "0628", "062028" or "2028-06". */
const TYPED_EXPIRY = {
  monthFirst: /^(\d{1,2}) ?[/. -] ?(\d{4}|\d{2})$/,
  digits: /^(\d{2})(\d{4}|\d{2})$/,
  yearFirst: /^(\d{4}) ?[/.-] ?(\d{1,2})$/,
} as const;

/**
 * A typed or pasted expiry month as the screens show it: "06/2028", "6/28", "062028" and "2028-06"
 * are all "06/28", in any script's digits. `null` for anything that is not a month of 2000–2099 — a year is never cut to
 * fit (bug 87).
 */
export function readExpiryMonth(typed: string): string | null {
  const text = foldDigits(typed).trim().replace(/\s+/g, ' ');
  const yearFirst = TYPED_EXPIRY.yearFirst.exec(text);
  const monthFirst = TYPED_EXPIRY.monthFirst.exec(text) ?? TYPED_EXPIRY.digits.exec(text);
  const month = yearFirst?.[2] ?? monthFirst?.[1];
  const year = yearFirst?.[1] ?? monthFirst?.[2];
  if (month === undefined || year === undefined) return null;
  const twoDigits = year.length === 2 || year.startsWith(EXPIRY_CENTURY);
  const screen = `${month.padStart(2, '0')}/${year.slice(-2)}`;
  return twoDigits && SCREEN_EXPIRY.test(screen) ? screen : null;
}

/** Whether an expiry month has already ended on the clinic's `today` — a batch is good through its month. */
export const isPastExpiry = (screen: string, today: string = appToday()): boolean =>
  expiryDaysLeft(screen, today) < 0;

// ── The wire ──

type ApiMedicineDocumented = NonNullable<ApiData<'/app/medicines/{medicine_id}', 'get'>>;
type ApiMedicineBatch = NonNullable<ApiMedicineDocumented['batches']>[number];

/**
 * A medicine as clinozy-be answers it: the documented shape plus what
 * change-pharmacy-record-fields added — the HSN code, the pack label, the units per pack and each
 * batch's MRP — which clinozy-be's OpenAPI response map does not list yet (F1). Once
 * `pnpm api:types` carries them, this is the documented shape again.
 */
type ApiMedicine = Omit<ApiMedicineDocumented, 'batches'> & {
  hsn_code?: string | null;
  pack_label?: string | null;
  units_per_pack?: number;
  batches?: (ApiMedicineBatch & { mrp?: number | null })[];
};

/** The six swatches a manufacturer takes (clinozy-be 11.A). */
export const MAKER_TONE_VALUES = [
  'lav',
  'sky',
  'butter',
  'blush',
  'sage',
  'mint',
] as const;

/** A manufacturer as a medicine, a supplier or an MR names it. */
export const makerWire = z.object({
  id: z.string(),
  name: z.string(),
  tone: z.enum(MAKER_TONE_VALUES),
});

/** One medicine as `GET /app/medicines[/:medicine_id]` answers it. */
export const medicineWire = wireSchema<ApiMedicine>()(
  z.object({
    id: z.string(),
    medicine_number: z.number().int(),
    name: z.string(),
    composition: z.string().nullable(),
    // A maker that can't be read is no maker: one record never fails the whole list.
    manufacturer: makerWire.nullable().catch(null),
    is_prescription_only: z.boolean(),
    hsn_code: z.string().nullable(),
    pack_label: z.string().nullable(),
    units_per_pack: z.number().int(),
    mrp: z.number(),
    gst_percent: z.union([
      z.literal(0),
      z.literal(5),
      z.literal(12),
      z.literal(18),
      z.literal(28),
    ]),
    price_before_gst: z.number(),
    min_stock: z.number().int(),
    max_stock: z.number().int(),
    quantity: z.number().int(),
    stock_level: z.enum(['ok', 'low', 'out']),
    nearest_expiry: z
      .object({ expiry_month: z.string(), batch_number: z.string() })
      .nullable(),
    near_expiry_discount_percent: z.number().nullable(),
    best_rate: z
      .object({ rate: z.number(), supplier_id: z.string(), supplier_name: z.string() })
      .nullable(),
    margin_percent: z.number().nullable(),
    is_quick: z.boolean(),
    needs_details: z.boolean(),
    batches: z.array(
      z.object({
        id: z.string(),
        batch_number: z.string(),
        expiry_month: z.string(),
        quantity: z.number().int(),
        purchase_rate: z.number().nullable(),
        mrp: z.number().nullable(),
        supplier_id: z.string().nullable(),
        is_expired: z.boolean(),
      }),
    ),
    supplier_prices: z.array(
      z.object({
        supplier_id: z.string(),
        supplier_name: z.string(),
        rate: z.number(),
        free_quantity: z.number().int(),
        lead_days: z.number().int(),
      }),
    ),
    created_at: z.string(),
    updated_at: z.string(),
  }),
);

// ── Rows ──

/** A medicine's manufacturer as a row names it: its pill. */
export interface MedicineMaker {
  id: string;
  name: string;
  tone: Tone;
}

/** One batch of a medicine: its number, "MM/YY", its units, what it was bought at and its MRP. */
interface MedicineBatchRow {
  id: string;
  batchNo: string;
  /** "MM/YY". */
  expiry: string;
  /** Units — packs while the medicine sells whole packs. */
  qty: number;
  /** A pack's purchase rate, rupees; null for an opening batch without one. */
  purchaseRate: number | null;
  /** The MRP printed on the batch, a pack's, rupees; null = the medicine's (D8). */
  mrp: number | null;
  supplierId: string | null;
  /** Its month has ended. */
  expired: boolean;
}

/** One supplier price: who sells it, at what, the free units and the lead time. */
interface MedicineSupplierPrice {
  supplierId: string;
  supplierName: string;
  /** Rupees. */
  rate: number;
  free: number;
  leadDays: number;
}

/** A stock level as the API reads it: Out at 0, Low at or below the reorder level, else OK. */
type MedicineStockLevel = 'ok' | 'low' | 'out';

/**
 * A medicine as every room reads it (`medical.md:45`): the record, its batches and supplier
 * prices, and what the server derives — the stock and its level, the batch that expires first,
 * the cheapest supplier price and the margin on the MRP. Money in rupees.
 */
export interface MedicineRow {
  id: string;
  /** "#458". */
  seq: number;
  name: string;
  composition: string | null;
  manufacturer: MedicineMaker | null;
  /** "Sold with": prescription only (blush) or over the counter (sage). */
  prescriptionOnly: boolean;
  /** The GST HSN code — 4, 6 or 8 digits; a bill line snapshots it. */
  hsnCode: string | null;
  /** The pack as printed ("1*10", "30GM"); a bill line's pack size snapshots it. */
  packLabel: string | null;
  /** Loose units in a pack: 1 sells whole packs only, 10 a strip sold one tablet at a time. */
  unitsPerPack: number;
  /** A pack's MRP, GST included (D45), rupees. */
  mrp: number;
  gstPct: number;
  /** The MRP less its GST, rupees. */
  priceBeforeGst: number;
  /** "Reorder at", in units. */
  minStock: number;
  /** "Fill up to", in units. */
  maxStock: number;
  /** Σ batch quantities, in units — expired ones too (MD4). */
  stock: number;
  /** What can be sold and what cannot, of `stock`. */
  stockParts: MedicineStockParts;
  stockLevel: MedicineStockLevel;
  /** The batch in stock that expires first, with its days to the end of its month. */
  nearest: { batchNo: string; expiry: string; daysLeft: number } | null;
  /** The near-expiry discount off the MRP, percent — 0 when none (Q-M3). */
  nearExpiryDiscountPct: number;
  /** The cheapest supplier price, with that supplier's name. */
  bestRate: { supplierId: string; supplierName: string; rate: number } | null;
  /** Margin on the MRP at the best rate, percent; `null` without a rate. */
  margin: number | null;
  /** Added from a picker — "Needs MRP and composition" until a full save. */
  isQuick: boolean;
  needsDetails: boolean;
  batches: MedicineBatchRow[];
  supplierRates: MedicineSupplierPrice[];
  createdAt: string;
  /** What a change sends back as `expected_updated_at`. */
  updatedAt: string;
}

/** A medicine as its row, on the clinic's `today` (the nearest batch's days left). */
export function toMedicineRow(
  wire: z.infer<typeof medicineWire>,
  today: string = appToday(),
): MedicineRow {
  const nearestExpiry = wire.nearest_expiry
    ? screenExpiryOf(wire.nearest_expiry.expiry_month)
    : null;
  const batches = wire.batches.map((batch) => ({
    id: batch.id,
    batchNo: batch.batch_number,
    expiry: screenExpiryOf(batch.expiry_month),
    qty: batch.quantity,
    purchaseRate: batch.purchase_rate,
    mrp: batch.mrp,
    supplierId: batch.supplier_id,
    expired: batch.is_expired,
  }));
  return {
    id: wire.id,
    seq: wire.medicine_number,
    name: wire.name,
    composition: wire.composition,
    manufacturer: wire.manufacturer,
    prescriptionOnly: wire.is_prescription_only,
    hsnCode: wire.hsn_code,
    packLabel: wire.pack_label,
    unitsPerPack: wire.units_per_pack,
    mrp: wire.mrp,
    gstPct: wire.gst_percent,
    priceBeforeGst: wire.price_before_gst,
    minStock: wire.min_stock,
    maxStock: wire.max_stock,
    stock: wire.quantity,
    stockParts: medicineStockParts(batches, today),
    stockLevel: wire.stock_level,
    nearest:
      wire.nearest_expiry && nearestExpiry
        ? {
            batchNo: wire.nearest_expiry.batch_number,
            expiry: nearestExpiry,
            daysLeft: expiryDaysLeft(nearestExpiry, today),
          }
        : null,
    nearExpiryDiscountPct: wire.near_expiry_discount_percent ?? 0,
    bestRate: wire.best_rate
      ? {
          supplierId: wire.best_rate.supplier_id,
          supplierName: wire.best_rate.supplier_name,
          rate: wire.best_rate.rate,
        }
      : null,
    margin: wire.margin_percent,
    isQuick: wire.is_quick,
    needsDetails: wire.needs_details,
    batches,
    supplierRates: wire.supplier_prices.map((price) => ({
      supplierId: price.supplier_id,
      supplierName: price.supplier_name,
      rate: price.rate,
      free: price.free_quantity,
      leadDays: price.lead_days,
    })),
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
  };
}

/** Units that sell at one price: a batch's, or the part of it a sale takes. */
export interface SalePacks {
  qty: number;
  /** A unit's price, in paise. */
  rate: number;
}

/** A unit's price at a pack MRP (rupees): over the pack's units, rounded down to the paisa. */
const unitPaise = (packMrp: number, unitsPerPack: number): number =>
  Math.floor(paiseOfRupees(packMrp) / Math.max(1, unitsPerPack));

/**
 * What a medicine's units sell at on a new sale, in the order a sale takes them — as clinozy-be
 * does (D2, D6, MD5): the unexpired batches, the earliest expiry first, each at the MRP printed on
 * it, else the medicine's; a loose-selling medicine at that pack MRP over its units.
 */
export function salePacks(
  medicine: Pick<MedicineRow, 'mrp' | 'unitsPerPack' | 'batches'>,
): SalePacks[] {
  return medicine.batches
    .filter((batch) => !batch.expired && batch.qty > 0)
    .map((batch) => ({
      qty: batch.qty,
      rate: unitPaise(batch.mrp ?? medicine.mrp, medicine.unitsPerPack),
    }));
}

/** What the next unit of a medicine sells at, paise — the first of its {@link salePacks}. */
export function saleUnitPaise(
  medicine: Pick<MedicineRow, 'mrp' | 'unitsPerPack' | 'batches'>,
): number {
  return salePacks(medicine)[0]?.rate ?? unitPaise(medicine.mrp, medicine.unitsPerPack);
}

// ── Writes ──

/** "Add a name" (`medical.md:174`). */
const MEDICINE_NAME_MESSAGE = 'Add a name';
/** "Enter the MRP" (`medical.md:178`). */
const MEDICINE_MRP_MESSAGE = 'Enter the MRP';
/** "Enter a rate for every supplier price" (`medical.md:182`). */
const MEDICINE_RATE_MESSAGE = 'Enter a rate for every supplier price';
/** An HSN code is 4, 6 or 8 digits — the GST lengths (D9). */
const HSN_CODE = /^(?:\d{4}|\d{6}|\d{8})$/;
/** "Enter the HSN code as 4, 6 or 8 digits". */
const HSN_CODE_MESSAGE = 'Enter the HSN code as 4, 6 or 8 digits';

/** The most loose units one pack holds (clinozy-be's `MEDICINE_UNITS_PER_PACK_MAX`). */
export const UNITS_PER_PACK_MAX = 1000;
/** A batch number's longest text (MD13). */
export const BATCH_NO_MAX = 20;
/**
 * The most packs one batch — and one line of a purchase order, free packs included — holds
 * (clinozy-be's `MEDICINE_QUANTITY_MAX`).
 */
export const BATCH_PACKS_MAX = 9999;
/** The most units a batch holds: its packs × the units in a pack (bug 58). */
export const batchUnitsMax = (unitsPerPack: number): number =>
  BATCH_PACKS_MAX * Math.max(1, Math.floor(unitsPerPack) || 1);
/** A pack label's longest text — the bill line's pack size (D9). */
export const PACK_LABEL_MAX = 30;

/** Whether a typed HSN code has a GST length: 4, 6 or 8 digits. */
export const isHsnCode = (code: string) => HSN_CODE.test(code);

/** The GST rates a medicine takes (clinozy-be 11.D). */
const MEDICINE_GST_VALUES = [0, 5, 12, 18, 28] as const;

/** One GST rate. */
export type MedicineGst = (typeof MEDICINE_GST_VALUES)[number];

/** A batch as the drawer sends it: its id when saved, "MM/YY", its units, the rate and MRP in rupees. */
const medicineBatchInputSchema = z.object({
  id: z.string().optional(),
  batchNo: z.string().trim().min(1, 'Enter the batch').max(20),
  expiry: z.string().regex(SCREEN_EXPIRY, 'Enter the expiry'),
  qty: z.number().int().nonnegative(),
  purchaseRate: z.number().nonnegative().nullable(),
  /** The MRP printed on the batch, a pack's; null = the medicine's. */
  mrp: z.number().positive().nullable(),
  supplierId: z.string().nullable(),
});

/** A supplier price as the drawer sends it — a picked supplier needs its rate. */
const supplierRateInputSchema = z.object({
  supplierId: z.string(),
  rate: z.number().refine((rate) => rate > 0, MEDICINE_RATE_MESSAGE),
  free: z.number().int().nonnegative(),
  leadDays: z.number().int().nonnegative(),
});

/**
 * Every field a client sends for a medicine: the reorder level never above the fill-up level, at
 * most 9,999 (H:2916), and a batch of at most 9,999 packs. The API checks everything again.
 */
export const medicineInputSchema = z
  .object({
    name: z.string().trim().min(1, MEDICINE_NAME_MESSAGE).max(120),
    composition: z.string().trim().max(160).nullable(),
    manufacturerId: z.string(),
    prescriptionOnly: z.boolean(),
    hsnCode: z.string().regex(HSN_CODE, HSN_CODE_MESSAGE).nullable(),
    packLabel: z.string().trim().min(1).max(PACK_LABEL_MAX).nullable(),
    unitsPerPack: z.number().int().min(1).max(UNITS_PER_PACK_MAX),
    mrp: z.number().refine((mrp) => mrp > 0, MEDICINE_MRP_MESSAGE),
    gstPct: z.union(MEDICINE_GST_VALUES.map((value) => z.literal(value))),
    minStock: z.number().int().min(0).max(9999),
    maxStock: z.number().int().min(0).max(9999),
    batches: z.array(medicineBatchInputSchema).max(50),
    supplierRates: z.array(supplierRateInputSchema).max(20),
  })
  .superRefine((input, ctx) => {
    if (input.minStock > input.maxStock) {
      ctx.addIssue({
        code: 'custom',
        path: ['minStock'],
        message: 'Reorder at can’t be above Fill up to',
      });
    }
    for (const [index, batch] of input.batches.entries()) {
      if (batch.qty <= batchUnitsMax(input.unitsPerPack)) continue;
      ctx.addIssue({
        code: 'custom',
        path: ['batches', index, 'qty'],
        message: `A batch holds up to ${BATCH_PACKS_MAX} packs`,
      });
    }
  });

/** What a medicine save sends — rupees, "MM/YY". */
export type MedicineInput = z.infer<typeof medicineInputSchema>;

/** The record's fields in the API's words. */
function medicineFieldsOf(input: MedicineInput) {
  return {
    name: input.name,
    composition: input.composition,
    manufacturer_id: input.manufacturerId,
    is_prescription_only: input.prescriptionOnly,
    hsn_code: input.hsnCode,
    pack_label: input.packLabel,
    units_per_pack: input.unitsPerPack,
    mrp: input.mrp,
    gst_percent: input.gstPct,
    min_stock: input.minStock,
    max_stock: input.maxStock,
    batches: input.batches.map((batch) => ({
      ...(batch.id ? { id: batch.id } : {}),
      batch_number: batch.batchNo,
      expiry_month: wireExpiryOf(batch.expiry),
      quantity: batch.qty,
      ...(batch.purchaseRate === null ? {} : { purchase_rate: batch.purchaseRate }),
      // The whole list replaces the saved one: a cleared MRP is sent as null.
      mrp: batch.mrp,
      ...(batch.supplierId === null ? {} : { supplier_id: batch.supplierId }),
    })),
    supplier_prices: input.supplierRates.map((rate) => ({
      supplier_id: rate.supplierId,
      rate: rate.rate,
      free_quantity: rate.free,
      lead_days: rate.leadDays,
    })),
  } satisfies ApiBody<'/app/medicines/{medicine_id}', 'patch'>;
}

/** A new medicine as `POST /app/medicines` takes it — a full record, never a quick one. */
export function medicineCreateBodyOf(
  input: MedicineInput,
): ApiBody<'/app/medicines', 'post'> {
  return { ...medicineFieldsOf(input), is_quick: false };
}

/**
 * A medicine edit as `PATCH /app/medicines/:id` takes it: the fields that changed — the batch and
 * supplier lists whole when either changed (the API replaces each list, keeping a batch by its id)
 * — with the read's `updated_at`; null when nothing changed. A full save clears "Needs MRP and
 * composition" on the server.
 */
export function medicineChangeOf(
  record: MedicineRow,
  input: MedicineInput,
): ApiBody<'/app/medicines/{medicine_id}', 'patch'> | null {
  const next = medicineFieldsOf(input);
  const saved = medicineFieldsOf({
    name: record.name,
    composition: record.composition,
    manufacturerId: record.manufacturer?.id ?? '',
    prescriptionOnly: record.prescriptionOnly,
    hsnCode: record.hsnCode,
    packLabel: record.packLabel,
    unitsPerPack: record.unitsPerPack,
    mrp: record.mrp,
    gstPct: record.gstPct as MedicineGst,
    minStock: record.minStock,
    maxStock: record.maxStock,
    batches: record.batches,
    supplierRates: record.supplierRates,
  });
  const change: ApiBody<'/app/medicines/{medicine_id}', 'patch'> = {};
  const keys = Object.keys(next) as (keyof typeof next)[];
  for (const key of keys) {
    if (JSON.stringify(next[key]) !== JSON.stringify(saved[key])) {
      Object.assign(change, { [key]: next[key] });
    }
  }
  if (record.isQuick && Object.keys(change).length === 0) {
    // A quick record saved as it is still becomes a full one.
    change.name = next.name;
  }
  if (Object.keys(change).length === 0) return null;
  return { ...change, expected_updated_at: record.updatedAt };
}

/**
 * A quick medicine from a picker's create row (`quickCreateMedicine`): the typed name — MRP ₹0 and
 * "Needs MRP and composition" on the server — under a manufacturer when one is known. A supplier
 * price needs its rate, so none is sent: the purchase order prices its line.
 */
export interface QuickMedicineInput {
  name: string;
  manufacturerId?: string | null;
}

/** A quick medicine as `POST /app/medicines` takes it. */
export function quickMedicineBodyOf(
  input: QuickMedicineInput,
): ApiBody<'/app/medicines', 'post'> {
  return {
    name: input.name.trim(),
    is_quick: true,
    ...(input.manufacturerId ? { manufacturer_id: input.manufacturerId } : {}),
  };
}

// ── Reads ──

/** The Medicines columns the server sorts by (`medical.md:47`). */
export type MedicineSortKey =
  'seq' | 'name' | 'manufacturer' | 'stock' | 'mrp' | 'margin';

/** One near-expiry window of the "Nearest expiry" filter, in days. */
type MedicineExpiryWindow = '30' | '60' | '90';

/**
 * `listMedicines`' params: name, composition, manufacturer or "#458"; "Low stock" (at or below the
 * reorder level); a batch in stock expiring within 30 / 60 / 90 days; any of these manufacturers;
 * Created; the sort.
 */
export interface MedicineListParams {
  q?: string;
  stock?: 'low';
  expiry?: MedicineExpiryWindow;
  manufacturer?: readonly string[];
  created?: CreatedFilter;
  sort?: MedicineSortKey;
  order?: 'asc' | 'desc';
}
