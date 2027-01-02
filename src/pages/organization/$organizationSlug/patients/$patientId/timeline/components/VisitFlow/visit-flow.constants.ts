import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import type { VisitCheck } from '@/shared/api/app/visits-contracts.ts';

/** The visit flow reads the patient file's namespace. */
export const VISIT_FLOW_NS = I18N_NAMESPACES.patientFile;

/**
 * The steps, in their fixed order (`patient-file.md:394`). Invoice and Collect are back on
 * clinozy-be's Payments (D156); the WhatsApp share goes (§6 #26), so the last step collects.
 */
export const VISIT_FLOW_STEPS = [
  'checks',
  'rx',
  'treatment',
  'invoice',
  'collect',
] as const;
/** One step. */
export type VisitFlowStep = (typeof VISIT_FLOW_STEPS)[number];

/**
 * The patient file's visit flow (KICKOFF §6.6 Visit flow; `patient-file.md:92–101,
 * 392–404`; H:758–768, H:4871–4898), verbatim.
 */
export const VISIT_FLOW_KEYS = {
  pill: 'visitFlow.pill',
  /** The pill while the visit is paused. */
  paused: 'visitFlow.paused',
  lead: 'visitFlow.lead',
  pause: 'visitFlow.pause',
  resume: 'visitFlow.resume',
  complete: 'visitFlow.complete',
  /** The end toast's parts, each only when it happened: "Visit completed · …". */
  completed: 'visitFlow.completed',
  packageUsed: 'visitFlow.packageUsed',
  /** The toast when a paid visit moves on to Pharmacy (bug 189, VC10). */
  sentToPharmacy: 'visitFlow.sentToPharmacy',
  followUp: 'visitFlow.followUp',
  loading: 'visitFlow.loading',
  /** "₹ ••••" — an amount while the file is masked (Q-F4). */
  masked: 'timeline.activity.masked',
  steps: {
    checks: 'visitFlow.steps.checks',
    rx: 'visitFlow.steps.rx',
    treatment: 'visitFlow.steps.treatment',
    invoice: 'visitFlow.steps.invoice',
    collect: 'visitFlow.steps.collect',
  } satisfies Record<VisitFlowStep, string>,
  checks: {
    labels: {
      consent: 'visitFlow.checks.labels.consent',
      photos: 'visitFlow.checks.labels.photos',
      allergies: 'visitFlow.checks.labels.allergies',
    } satisfies Record<VisitCheck, string>,
    hints: {
      consent: 'visitFlow.checks.hints.consent',
      photos: 'visitFlow.checks.hints.photos',
      allergies: 'visitFlow.checks.hints.allergies',
    } satisfies Record<VisitCheck, string>,
    /** "2 checks left" (plural). */
    left: 'visitFlow.checks.left',
    done: 'visitFlow.checks.done',
  },
  rx: {
    /** "⚡ Hair fall kit". */
    kit: 'visitFlow.rx.kit',
    write: 'visitFlow.rx.write',
    empty: 'visitFlow.rx.empty',
    /** Toast: "Hair fall kit prescribed". */
    prescribed: 'visitFlow.rx.prescribed',
    /** Why a kit was not saved in one tap (bug 69): it matches an allergy, or could not be checked. */
    allergy: 'visitFlow.rx.allergy',
    unchecked: 'visitFlow.rx.unchecked',
  },
  treatment: {
    /** "⚡ Repeat · LHR Full Face · session 2". */
    repeat: 'visitFlow.treatment.repeat',
    /** "⚡ Repeat · LHR Full Face" — on a package, which numbers the session itself. */
    repeatPackage: 'visitFlow.treatment.repeatPackage',
    new: 'visitFlow.treatment.new',
    memo: 'visitFlow.treatment.memo',
    /** "Uses 1 session of LHR Full Face · B4G7". */
    pack: 'visitFlow.treatment.pack',
    blocked: 'visitFlow.treatment.blocked',
    empty: 'visitFlow.treatment.empty',
    last: 'visitFlow.treatment.last',
    /** "LHR Full Face · session 2". */
    done: 'visitFlow.treatment.done',
    /** Toast: "Session 2 recorded with last settings". */
    repeated: 'visitFlow.treatment.repeated',
  },
  invoice: {
    create: 'visitFlow.invoice.create',
    custom: 'visitFlow.invoice.custom',
    /** Toast: "Nothing to bill" — the visit has no session to bill. */
    nothing: 'visitFlow.invoice.nothing',
    /** "2 items ready" (plural) — the visit's sessions still to bill. */
    ready: 'visitFlow.invoice.ready',
    covered: 'visitFlow.invoice.covered',
    /** "Billed earlier · nothing to bill" — covered by a single treatment billed ahead. */
    billedEarlier: 'visitFlow.invoice.billedEarlier',
    /** "Skin tightening is not on the price list – add it to the bill". */
    unlisted: 'visitFlow.invoice.unlisted',
    /** "Add the consultation fee to the bill" — several on the price list. */
    consultation: 'visitFlow.invoice.consultation',
    empty: 'visitFlow.invoice.empty',
    /** "#7 · ₹1,533.41". */
    done: 'visitFlow.invoice.done',
  },
  collect: {
    /** "Collect ₹1,500" — Receive payment against the visit's invoice. */
    action: 'visitFlow.collect.action',
    /** "₹1,500 due". */
    due: 'visitFlow.collect.due',
    nothing: 'visitFlow.collect.nothing',
    /** "Invoice the visit first". */
    waiting: 'visitFlow.collect.waiting',
  },
} as const;

/** The flow's test ids (`docs/reference/e2e-testids-inventory.md` › Patient file visit flow). */
export const VISIT_FLOW_TEST_IDS = {
  root: 'visit-flow',
  pause: 'visit-flow-pause',
  resume: 'visit-flow-resume',
  complete: 'visit-flow-complete',
  step: (step: VisitFlowStep) => `visit-flow-step-${step}`,
  /** A step's Retry, when its read failed. */
  retry: (step: VisitFlowStep) => `visit-flow-retry-${step}`,
  check: (check: VisitCheck) => `visit-flow-check-${check}`,
  kit: 'visit-flow-kit',
  writeRx: 'visit-flow-write-rx',
  repeat: 'visit-flow-repeat',
  newTreatment: 'visit-flow-new-treatment',
  createInvoice: 'visit-flow-create-invoice',
  customInvoice: 'visit-flow-custom-invoice',
  collect: 'visit-flow-collect',
} as const;
