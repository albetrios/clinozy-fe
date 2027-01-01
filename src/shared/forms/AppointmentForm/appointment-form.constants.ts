import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import type { AppointmentType } from '@/shared/api/app/app-schema.ts';

/**
 * The appointment form's copy lives in `app`, not the room's
 * `appointments`: the form is shared — the Appointments room opens it, and the
 * lead drawer and the task drawer stack it (KICKOFF §6.4). The status
 * machine's words, the cancel confirm and the booking toasts are the clinic
 * vocabulary's (`APP_KEYS.appointments`).
 */
export const APPOINTMENT_FORM_NS = I18N_NAMESPACES.app;

const TYPE_KEYS = (prefix: string): Readonly<Record<AppointmentType, string>> => ({
  consultation: `${prefix}.consultation`,
  follow_up: `${prefix}.follow_up`,
  treatment: `${prefix}.treatment`,
  package_session: `${prefix}.package_session`,
  other: `${prefix}.other`,
});

/** Key paths for the appointment form (`appointments.md` › Copy, verbatim). */
export const APPOINTMENT_FORM_KEYS = {
  title: {
    /** Edit and Reschedule while the booking loads. */
    loading: 'appointmentForm.title.loading',
    create: 'appointmentForm.title.create',
    /** "Appointment #<seq>". */
    edit: 'appointmentForm.title.edit',
    /** "Reschedule #<seq>". */
    reschedule: 'appointmentForm.title.reschedule',
  },
  sub: 'appointmentForm.sub',
  who: {
    search: 'appointmentForm.who.search',
    searchLabel: 'appointmentForm.who.searchLabel',
    /** A search hit with a patient file. */
    patient: 'appointmentForm.who.patient',
    newContact: 'appointmentForm.who.newContact',
    mobile: 'appointmentForm.who.mobile',
    name: 'appointmentForm.who.name',
    mobileLabel: 'appointmentForm.who.mobileLabel',
    save: 'appointmentForm.who.save',
    addName: 'appointmentForm.who.addName',
    mobileDigits: 'appointmentForm.who.mobileDigits',
    /** Ten digits, but not a first digit an Indian mobile has (6–9). */
    mobileStart: 'appointmentForm.who.mobileStart',
  },
  links: {
    connected: 'appointmentForm.links.connected',
    /** A chip: "#<seq> · <status>". */
    chip: 'appointmentForm.links.chip',
    /** A chip's tooltip: "Lead #<seq> · <source> · owner <name>". */
    chipHint: 'appointmentForm.links.chipHint',
    movesAtCheckIn: 'appointmentForm.links.movesAtCheckIn',
  },
  status: {
    section: 'appointmentForm.status.section',
    group: 'appointmentForm.status.group',
    copy: 'appointmentForm.status.copy',
    copyHint: 'appointmentForm.status.copyHint',
    cancelVisit: 'appointmentForm.status.cancelVisit',
    cancelHint: 'appointmentForm.status.cancelHint',
    /** The cancelled banner's line: "<reason> · slot released · reminders stopped". */
    cancelledReason: 'appointmentForm.status.cancelledReason',
    cancelledNoReason: 'appointmentForm.status.cancelledNoReason',
    restore: 'appointmentForm.status.restore',
    /** "Rescheduled · was <day> <time> …" — Confirmed, then Scheduled. */
    rescheduledConfirm: 'appointmentForm.status.rescheduledConfirm',
    rescheduled: 'appointmentForm.status.rescheduled',
  },
  details: {
    title: 'appointmentForm.details.title',
    /** Checked in: why type, treatment, doctor and length no longer change (bug 156). */
    lockedHint: 'appointmentForm.details.lockedHint',
    type: 'appointmentForm.details.type',
    typeGroup: 'appointmentForm.details.typeGroup',
    types: TYPE_KEYS('appointmentForm.details.types'),
    /** Each type chip's tooltip. */
    typeHints: TYPE_KEYS('appointmentForm.details.typeHints'),
    /** The line under the chips (Treatment and Package session have none). */
    typeLines: {
      consultation: 'appointmentForm.details.typeLines.consultation',
      /** The branch lists several consultations: the desk picks the fee. */
      consultationPick: 'appointmentForm.details.typeLines.consultationPick',
      follow_up: 'appointmentForm.details.typeLines.follow_up',
      other: 'appointmentForm.details.typeLines.other',
    },
    treatment: 'appointmentForm.details.treatment',
    pickTreatment: 'appointmentForm.details.pickTreatment',
    /** A saved visit's treatment no longer on the list: "<name> (not sold any more)" (bug 203). */
    notSold: 'appointmentForm.details.notSold',
    /** "{{name}} (not sold at this branch)" — an old visit's treatment another branch sells. */
    notSoldHere: 'appointmentForm.details.notSoldHere',
    searchTreatments: 'appointmentForm.details.searchTreatments',
    common: 'appointmentForm.details.common',
    fromOfferings: 'appointmentForm.details.fromOfferings',
    branch: 'appointmentForm.details.branch',
    pickBranch: 'appointmentForm.details.pickBranch',
    /** The booking's own branch, no longer open: its name is no longer read. */
    /**
     * "Can't book here" — a booking's branch off the open list: closed, or not the member's (the
     * website cannot tell which, so it claims neither).
     */
    branchNotBookable: 'appointmentForm.details.branchNotBookable',
    branchNotBookableHint: 'appointmentForm.details.branchNotBookableHint',
    doctor: 'appointmentForm.details.doctor',
    pickDoctor: 'appointmentForm.details.pickDoctor',
    searchDoctors: 'appointmentForm.details.searchDoctors',
    /** The booking's doctor is suspended or has left: under the field, in place of the times, on save. */
    doctorInactive: 'appointmentForm.details.doctorInactive',
    /** An old visit's doctor who no longer works at its branch: "<name> (not at this branch)" (bug 202). */
    notAtBranch: 'appointmentForm.details.notAtBranch',
    /** A new branch the picked doctor does not work at: the pick is cleared and said (bug 202). */
    doctorLeftBranch: 'appointmentForm.details.doctorLeftBranch',
    /** A new branch that does not sell the picked treatment: cleared and said (bug 198). */
    treatmentNotSold: 'appointmentForm.details.treatmentNotSold',
    /** The picked treatment was switched off meanwhile: cleared and said (bug 203). */
    treatmentRetired: 'appointmentForm.details.treatmentRetired',
    length: 'appointmentForm.details.length',
    /** "<n> min" on a chip, "<n> minutes" its tooltip. */
    minutes: 'appointmentForm.details.minutes',
    minutesHint: 'appointmentForm.details.minutesHint',
    reason: 'appointmentForm.details.reason',
    reasonPlaceholder: 'appointmentForm.details.reasonPlaceholder',
    notes: 'appointmentForm.details.notes',
    notesPlaceholder: 'appointmentForm.details.notesPlaceholder',
  },
  slot: {
    title: 'appointmentForm.slot.title',
    nextWeek: 'appointmentForm.slot.nextWeek',
    calendar: 'appointmentForm.slot.calendar',
    previousMonth: 'appointmentForm.slot.previousMonth',
    nextMonth: 'appointmentForm.slot.nextMonth',
    step: 'appointmentForm.slot.step',
    /** "<n> min". */
    stepOption: 'appointmentForm.slot.stepOption',
    /** The collapsed card's "Date" (its pair with "Time"). */
    date: 'appointmentForm.slot.date',
    time: 'appointmentForm.slot.time',
    pickDate: 'appointmentForm.slot.pickDate',
    /** An open day with no free start left. */
    none: 'appointmentForm.slot.none',
    /** The day's read is on its way / failed / not asked (no open branch or no doctor). */
    loading: 'appointmentForm.slot.loading',
    failed: 'appointmentForm.slot.failed',
    unasked: 'appointmentForm.slot.unasked',
    /** Why the server closed the day (`closed_reason`); `holiday` takes `{{label}}`. */
    closed: {
      past: 'appointmentForm.slot.closed.past',
      branchInactive: 'appointmentForm.slot.closed.branchInactive',
      closedDay: 'appointmentForm.slot.closed.closedDay',
      holiday: 'appointmentForm.slot.closed.holiday',
      doctorOff: 'appointmentForm.slot.closed.doctorOff',
      /** The doctor does not work at the branch (bug 202). */
      doctorNotAtBranch: 'appointmentForm.slot.closed.doctorNotAtBranch',
    },
    am: 'appointmentForm.slot.am',
    pm: 'appointmentForm.slot.pm',
    /** "<hour> <AM/PM>" — a row's name. */
    hour: 'appointmentForm.slot.hour',
    free: 'appointmentForm.slot.free',
    locked: 'appointmentForm.slot.locked',
    lockedSummary: 'appointmentForm.slot.lockedSummary',
    lockedToast: 'appointmentForm.slot.lockedToast',
    /** A picked time a new length no longer fits: "<time> no longer fits a <n>-minute visit · …". */
    clearedLength: 'appointmentForm.slot.clearedLength',
    /** A picked time whose start passed: "<time> has passed · pick a time". */
    clearedPassed: 'appointmentForm.slot.clearedPassed',
  },
  footer: {
    pickTime: 'appointmentForm.footer.pickTime',
    book: 'appointmentForm.footer.book',
    move: 'appointmentForm.footer.move',
    saveChanges: 'appointmentForm.footer.saveChanges',
    minutes: 'appointmentForm.footer.minutes',
  },
  validation: {
    who: 'appointmentForm.validation.who',
    slot: 'appointmentForm.validation.slot',
    passed: 'appointmentForm.validation.passed',
    taken: 'appointmentForm.validation.taken',
    doctor: 'appointmentForm.validation.doctor',
    /** Start visit with nobody at the branch who can be the doctor (bug 199). */
    noDoctorAtBranch: 'appointmentForm.validation.noDoctorAtBranch',
    /** No open branch to book at. */
    branch: 'appointmentForm.validation.branch',
    /** The fields are saved, the status move after them is not. */
    statusNotSaved: 'appointmentForm.validation.statusNotSaved',
  },
  copied: 'appointmentForm.copied',
} as const;

/**
 * `data-testid`s of the form. The drawer takes the routes' ids — the New
 * appointment drawer and the appointment drawer — and its parts derive theirs
 * (`<drawer>-save`, `-close` …).
 */
export const APPOINTMENT_FORM_TEST_IDS = {
  /** New (`create/`, a stacked booking). */
  createDrawer: 'new-appointment-drawer',
  /** Edit and Reschedule (`$appointmentId/`). */
  drawer: 'appointment-drawer',
  form: 'appointment-form',
  /** The root of the contact picker's own ids (`appointment-form-who-quick-add-name` …). */
  who: 'appointment-form-who',
  whoSearch: 'appointment-form-who-search',
  whoHit: 'appointment-form-who-hit',
  /** The contact picker's add row. */
  whoCreate: 'appointment-form-who-create',
  whoNoMatch: 'appointment-form-who-no-match',
  whoCard: 'appointment-form-who-card',
  whoMobile: 'appointment-form-who-mobile',
  whoEdit: 'appointment-form-who-edit',
  whoEditName: 'appointment-form-who-edit-name',
  whoEditMobile: 'appointment-form-who-edit-mobile',
  whoEditSave: 'appointment-form-who-edit-save',
  connectedLead: 'appointment-form-connected-lead',
  status: 'appointment-form-status',
  statusTile: (status: string) => `appointment-form-status-${status}`,
  statusHint: 'appointment-form-status-hint',
  cancelled: 'appointment-form-cancelled',
  restore: 'appointment-form-restore',
  rescheduled: 'appointment-form-rescheduled',
  copy: 'appointment-form-copy',
  rebook: 'appointment-form-rebook',
  cancelVisit: 'appointment-form-cancel-visit',
  details: 'appointment-form-details',
  detailsToggle: 'appointment-form-details-toggle',
  /** Step 1's "Next: Date & time →". */
  detailsNext: 'appointment-form-details-next',
  /** Checked in: the line saying why step 1's slot fields are fixed. */
  detailsLocked: 'appointment-form-details-locked',
  type: 'appointment-form-type',
  treatment: 'appointment-form-treatment',
  branch: 'appointment-form-branch',
  doctor: 'appointment-form-doctor',
  doctorInactive: 'appointment-form-doctor-inactive',
  length: 'appointment-form-length',
  reason: 'appointment-form-reason',
  notes: 'appointment-form-notes',
  slot: 'appointment-form-slot',
  slotToggle: 'appointment-form-slot-toggle',
  /** The quick dates; each chip is `<id>-today` · `-tomorrow` · `-next-week`. */
  quickDate: 'appointment-form-quick',
  calendar: 'appointment-form-calendar',
  calendarDay: 'appointment-form-calendar-day',
  calendarPrevious: 'appointment-form-calendar-previous',
  calendarNext: 'appointment-form-calendar-next',
  slotStep: 'appointment-form-slot-step',
  slotHour: 'appointment-form-slot-hour',
  slotTime: 'appointment-form-slot-time',
  /** The line in place of the grid: no date, a closed day, no free start. */
  slotHint: 'appointment-form-slot-hint',
  chat: 'appointment-form-chat',
} as const;
