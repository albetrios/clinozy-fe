import type { I18nLocale } from '@/lib/i18n/locales.ts';
import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import type { InvoiceStatus } from '@/shared/api/app/app-money.ts';
import type {
  BodyPart,
  OfferingSpecialty,
  PoStage,
  RxMeal,
  RxTiming,
} from '@/shared/api/app/app-schema.ts';

/**
 * Print template copy has its own namespace, `print`: loaded on demand by
 * `printDocument` (in the print language, whatever the screen's), so the
 * sheets' words never ride the entry bundle.
 */
export const PRINT_TEMPLATE_NS = I18N_NAMESPACES.print;

/**
 * The language a sheet prints in. Prints and patient messages are English at
 * launch (Q-X2) — not the screen's language: a patient reads the prescription,
 * and Gujarati and Hindi templates come later, with native review.
 */
export const PRINT_LANGUAGE: I18nLocale = 'en';

/**
 * How wide a name the running line prints (160), in units of a Latin letter: Chromium draws a
 * margin box's text whole — overflow and its ellipsis do nothing there — so a longer name would
 * push the number, the date and "(continued)" off the paper's edge. A wide grapheme (a CJK,
 * Hangul or full-width letter, an emoji or a flag) prints about as wide as two Latin letters and
 * counts as two (`graphemeUnits`). In 48 units even a name of the widest Latin letter ("W") keeps
 * the line on the paper (an order's: to 198mm of 210), and so do 24 CJK letters or 24 emoji; 48
 * of those, counted as one each, ran it to 205.7mm and 209.7mm. A real 80-character supplier name
 * cut to 48 ends at 134mm.
 */
const RUNNING_NAME_MAX = 48;

/**
 * The first code points of the East Asian Wide and Fullwidth letters (Unicode's
 * `East_Asian_Width` W and F, which a regular expression cannot test): Hangul, the CJK
 * radicals, punctuation, kana and ideographs, Yi, the full-width forms — and a flag.
 */
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1b000, 0x1b16f],
  // A flag's regional letters: not East Asian Wide, but a flag prints as wide as an emoji.
  [0x1f1e6, 0x1f1ff],
  [0x20000, 0x3fffd],
];

/** A pictograph — an emoji, the first of an emoji sequence. */
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

/** What turns a letter into its emoji: the keycap "1️⃣" (U+FE0F, the emoji presentation selector). */
const EMOJI_PRESENTATION = '\uFE0F';

/** How many Latin letters' width a grapheme prints: two for a wide letter or an emoji, else one. */
function graphemeUnits(grapheme: string): number {
  const code = grapheme.codePointAt(0) ?? 0;
  const wide = WIDE_RANGES.some(([first, last]) => code >= first && code <= last);
  return wide || PICTOGRAPH.test(grapheme) || grapheme.includes(EMOJI_PRESENTATION)
    ? 2
    : 1;
}

/**
 * `name` as the running line prints it: at most `RUNNING_NAME_MAX` units wide (`graphemeUnits`),
 * a wider one cut (between graphemes, never inside an emoji or a combining mark) and ended with
 * "…", which counts as one.
 */
export function runningName(name: string): string {
  const graphemes = Array.from(
    new Intl.Segmenter(PRINT_LANGUAGE, { granularity: 'grapheme' }).segment(name.trim()),
    ({ segment }) => ({ segment, units: graphemeUnits(segment) }),
  );
  const width = graphemes.reduce((sum, { units }) => sum + units, 0);
  if (width <= RUNNING_NAME_MAX) return graphemes.map(({ segment }) => segment).join('');
  let kept = '';
  let used = 0;
  for (const { segment, units } of graphemes) {
    if (used + units > RUNNING_NAME_MAX - 1) break;
    kept += segment;
    used += units;
  }
  return `${kept.trimEnd()}…`;
}

/** The print dialog opens this long after the sheet renders (H:4423, H:4425). */
export const PRINT_OPEN_DELAY_MS = 260;

/** Key paths in the `print` namespace (copy verbatim from H:434–514). */
export const PRINT_TEMPLATE_KEYS = {
  patientInformation: 'patientInformation',
  name: 'name',
  contact: 'contact',
  gstin: 'gstin',
  /** What every page after the first repeats at its top: "<name> · <number> · <date> (continued)" (160). */
  runningLine: 'runningLine',
  /** "Thank you for choosing <clinic> for your … needs" — by the clinic's specialty. */
  thanks: {
    skin: 'thanks.skin',
    hair: 'thanks.hair',
    dental: 'thanks.dental',
    gynac: 'thanks.gynac',
    physio: 'thanks.physio',
    general: 'thanks.general',
  } satisfies Record<OfferingSpecialty, string>,
  /** The Medical sheet thanks for "medicine needs" whatever the specialty. */
  thanksMedicine: 'thanksMedicine',
  invoice: {
    customerInformation: 'invoice.customerInformation',
    invoiceDetails: 'invoice.invoiceDetails',
    saleDetails: 'invoice.saleDetails',
    phone: 'invoice.phone',
    invoiceDate: 'invoice.invoiceDate',
    saleDate: 'invoice.saleDate',
    invoiceNumber: 'invoice.invoiceNumber',
    saleNumber: 'invoice.saleNumber',
    status: 'invoice.status',
    statuses: {
      paid: 'invoice.statuses.paid',
      partial: 'invoice.statuses.partial',
      unpaid: 'invoice.statuses.unpaid',
    } satisfies Record<InvoiceStatus, string>,
    items: 'invoice.items',
    medicineItems: 'invoice.medicineItems',
    item: 'invoice.item',
    medicineName: 'invoice.medicineName',
    packSize: 'invoice.packSize',
    /** The GST HSN code a pharmacy line was billed with (change-pharmacy-record-fields D3). */
    hsn: 'invoice.hsn',
    qty: 'invoice.qty',
    amount: 'invoice.amount',
    discount: 'invoice.discount',
    gst: 'invoice.gst',
    gstIncluded: 'invoice.gstIncluded',
    netAmount: 'invoice.netAmount',
    notes: 'invoice.notes',
    noNotes: 'invoice.noNotes',
    paymentSummary: 'invoice.paymentSummary',
    totalAmount: 'invoice.totalAmount',
    taxableAmount: 'invoice.taxableAmount',
    gstTotal: 'invoice.gstTotal',
    billAmount: 'invoice.billAmount',
    balanceDue: 'invoice.balanceDue',
  },
  prescription: {
    patientId: 'prescription.patientId',
    age: 'prescription.age',
    years: 'prescription.years',
    /** "7 days" before a line's note. */
    days: 'prescription.days',
    details: 'prescription.details',
    /** "DRAFT" — across and over a prescription no doctor approved (bug 70). */
    draft: 'prescription.draft',
    draftNote: 'prescription.draftNote',
    date: 'prescription.date',
    number: 'prescription.number',
    doctor: 'prescription.doctor',
    medicines: 'prescription.medicines',
    medicine: 'prescription.medicine',
    dosage: 'prescription.dosage',
    when: 'prescription.when',
    where: 'prescription.where',
    qty: 'prescription.qty',
    remark: 'prescription.remark',
    sos: 'prescription.sos',
    labReports: 'prescription.labReports',
    noLabReports: 'prescription.noLabReports',
    procedures: 'prescription.procedures',
    noProcedures: 'prescription.noProcedures',
    advice: 'prescription.advice',
    noAdvice: 'prescription.noAdvice',
    followUp: 'prescription.followUp',
    followUpDate: 'prescription.followUpDate',
    signature: 'prescription.signature',
    signHere: 'prescription.signHere',
    meal: {
      before: 'prescription.meal.before',
      after: 'prescription.meal.after',
    } satisfies Record<RxMeal, string>,
    timing: {
      empty_stomach: 'prescription.timing.empty_stomach',
      with_meal: 'prescription.timing.with_meal',
      morning: 'prescription.timing.morning',
      night: 'prescription.timing.night',
      morning_night: 'prescription.timing.morning_night',
      thrice_week: 'prescription.timing.thrice_week',
      once_week: 'prescription.timing.once_week',
      alternate_days: 'prescription.timing.alternate_days',
    } satisfies Record<RxTiming, string>,
    /** `other` prints the line's own `bodyPartText`. */
    bodyPart: {
      face: 'prescription.bodyPart.face',
      scalp: 'prescription.bodyPart.scalp',
      hair: 'prescription.bodyPart.hair',
      body: 'prescription.bodyPart.body',
      chest: 'prescription.bodyPart.chest',
      back: 'prescription.bodyPart.back',
      underarm: 'prescription.bodyPart.underarm',
      legs: 'prescription.bodyPart.legs',
      arms: 'prescription.bodyPart.arms',
    } satisfies Record<Exclude<BodyPart, 'other'>, string>,
  },
  /**
   * The purchase order sheet (Q-M7) — no design draws it: the invoice sheet's
   * anatomy, its items, notes and summary words reused from `invoice`.
   */
  purchaseOrder: {
    supplierInformation: 'purchaseOrder.supplierInformation',
    orderDetails: 'purchaseOrder.orderDetails',
    orderDate: 'purchaseOrder.orderDate',
    /** "Purchase Order:" over "PO #431". */
    orderNumber: 'purchaseOrder.orderNumber',
    /** The supplier's own bill number — the drawer's "Invoice no.". */
    invoiceNumber: 'purchaseOrder.invoiceNumber',
    gstin: 'purchaseOrder.gstin',
    stages: {
      ordered: 'purchaseOrder.stages.ordered',
      received: 'purchaseOrder.stages.received',
      paid: 'purchaseOrder.stages.paid',
      cancelled: 'purchaseOrder.stages.cancelled',
    } satisfies Record<PoStage, string>,
    batch: 'purchaseOrder.batch',
    expiry: 'purchaseOrder.expiry',
    free: 'purchaseOrder.free',
    rate: 'purchaseOrder.rate',
    paid: 'purchaseOrder.paid',
    /** The supplier's credits set off against the order (MD11). */
    credited: 'purchaseOrder.credited',
    /** The footer's first line: the clinic the order is from. */
    issuedBy: 'purchaseOrder.issuedBy',
    /** Under a received order's line that never came — printed at ₹0, off the bill. */
    notArrived: 'purchaseOrder.notArrived',
  },
} as const;

/** Test ids of the print host and the sheets (`docs/reference/e2e-testids-inventory.md`). */
export const PRINT_TEMPLATE_TEST_IDS = {
  root: 'print-root',
  invoice: 'invoice-print',
  invoiceItems: 'invoice-print-items',
  /** A line's description under its name on the invoice sheet. */
  invoiceLineDescription: 'invoice-print-line-description',
  invoiceSummary: 'invoice-print-summary',
  /** The word across a sheet that is not final. */
  draftMark: 'print-draft-mark',
  prescription: 'prescription-print',
  /** A draft's banner over the sheet's boxes. */
  prescriptionDraft: 'prescription-print-draft',
  prescriptionItems: 'prescription-print-items',
  purchaseOrder: 'purchase-order-print',
  purchaseOrderItems: 'purchase-order-print-items',
  purchaseOrderSummary: 'purchase-order-print-summary',
  /** The order's note in the Notes box. */
  purchaseOrderNote: 'purchase-order-print-note',
  footer: 'print-footer',
} as const;
