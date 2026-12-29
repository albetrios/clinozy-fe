import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import type { Tone } from '@/shared/api/app/app-schema.ts';
import type { ContactChannel } from '@/shared/api/app/contacts-contracts.ts';
import {
  type AppIcon,
  InstagramMark,
  Phone,
  WhatsAppMark,
} from '@/shared/icons/index.ts';

import type {
  ContactPreferencePreset,
  CustomPreferenceProblem,
} from './contact-editor-value.ts';

/**
 * The contact editor's copy (`leads.md:439–443`) lives in the shared `app`
 * namespace: a contact card in any room opens it. The channel names and the
 * band's "+ Lead" · "+ Appointment" · "+ Patient" are the clinic's own
 * (`APP_KEYS.channels`, `PERSON_CARD_KEYS`).
 */
export const CONTACT_EDITOR_NS = I18N_NAMESPACES.app;

/** The contact editor's keys, verbatim from the design. */
export const CONTACT_EDITOR_KEYS = {
  title: 'contactEditor.title',
  sub: 'contactEditor.sub',
  /** The band's name until one is typed. */
  newContact: 'contactEditor.newContact',
  steps: {
    identity: 'contactEditor.steps.identity',
    preferences: 'contactEditor.steps.preferences',
  },
  idHelp: 'contactEditor.idHelp',
  idTooltip: 'contactEditor.idTooltip',
  /** "Copy contact ID <id>". */
  idAria: 'contactEditor.idAria',
  /** "Contact ID <id> copied". */
  idCopied: 'contactEditor.idCopied',
  firstName: 'contactEditor.firstName',
  firstNamePlaceholder: 'contactEditor.firstNamePlaceholder',
  lastName: 'contactEditor.lastName',
  lastNamePlaceholder: 'contactEditor.lastNamePlaceholder',
  mobiles: 'contactEditor.mobiles',
  /** "Mobile <n>". */
  mobileAria: 'contactEditor.mobileAria',
  primary: 'contactEditor.primary',
  primaryTitle: 'contactEditor.primaryTitle',
  setPrimary: 'contactEditor.setPrimary',
  setPrimaryTitle: 'contactEditor.setPrimaryTitle',
  /** "<number> is now the primary number". */
  primaryChanged: 'contactEditor.primaryChanged',
  whatsAppOn: 'contactEditor.whatsAppOn',
  whatsAppOff: 'contactEditor.whatsAppOff',
  removeNumber: 'contactEditor.removeNumber',
  addNumber: 'contactEditor.addNumber',
  /** "At most <max> numbers · remove one" — likewise for the handles and the preferences. */
  numbersMax: 'contactEditor.numbersMax',
  addInstagram: 'contactEditor.addInstagram',
  handlePlaceholder: 'contactEditor.handlePlaceholder',
  /** "Instagram <n>". */
  handleAria: 'contactEditor.handleAria',
  removeHandle: 'contactEditor.removeHandle',
  removeHandleTitle: 'contactEditor.removeHandleTitle',
  /** "Removed <handle>". */
  handleRemoved: 'contactEditor.handleRemoved',
  addHandle: 'contactEditor.addHandle',
  /** A saved handle's row, emptied. */
  handleEmptied: 'contactEditor.handleEmptied',
  handlesMax: 'contactEditor.handlesMax',
  defaultChannel: 'contactEditor.defaultChannel',
  /** "· switches to the last channel used", muted after the label. */
  defaultChannelHint: 'contactEditor.defaultChannelHint',
  custom: 'contactEditor.custom',
  customPlaceholder: 'contactEditor.customPlaceholder',
  customAria: 'contactEditor.customAria',
  /** Why typed words, or one more choice, are refused — under the box. */
  preferenceProblems: {
    characters: 'contactEditor.customCharacters',
    /** "Use <min> to <max> characters". */
    length: 'contactEditor.customLength',
    /** "At most <max> preferences · remove one". */
    max: 'contactEditor.preferencesMax',
  } satisfies Record<CustomPreferenceProblem, string>,
  /** What stops Done, under its field — the quick add's own words for the same rules. */
  problems: {
    firstName: 'contactPick.quickAdd.addName',
    needed: 'contactPick.quickAdd.needMobile',
    /** A saved number's row, emptied. */
    emptied: 'contactEditor.numberEmptied',
    length: 'contactPick.quickAdd.mobileDigits',
    start: 'contactPick.quickAdd.mobileStart',
  },
  done: 'contactEditor.done',
  /** "Contact updated · applies everywhere" — a save from a lead or a contact card. */
  updated: 'contactEditor.updated',
  /** What someone else saved in a field changed here too — under it, no error. */
  other: {
    /** "Someone else saved: <value>". */
    saved: 'contactEditor.other.saved',
    /** The booking form's: true whoever saved it, this desk's own lost save too. */
    savedName: 'contactEditor.other.savedName',
    noLastName: 'contactEditor.other.noLastName',
    /** "Someone else set as primary: <number>". */
    primary: 'contactEditor.other.primary',
  },
  /** A save met by another one; "Reload" joins the two (`joinContactEdits`). */
  conflict: {
    changed: 'contactEditor.conflict.changed',
    sinceTry: 'contactEditor.conflict.sinceTry',
    landed: 'contactEditor.conflict.landed',
  },
  /** The preset preferences' labels, by their tags. */
  preferences: {
    no_calls: 'contactEditor.preferences.noCalls',
    sundays_only: 'contactEditor.preferences.sundaysOnly',
    weekdays_only: 'contactEditor.preferences.weekdaysOnly',
    after_six_pm: 'contactEditor.preferences.afterSix',
    mornings: 'contactEditor.preferences.mornings',
    evenings: 'contactEditor.preferences.evenings',
    weekends_only: 'contactEditor.preferences.weekendsOnly',
    gujarati: 'contactEditor.preferences.gujarati',
    hindi: 'contactEditor.preferences.hindi',
    english: 'contactEditor.preferences.english',
    female_doctor: 'contactEditor.preferences.femaleDoctor',
    text_before_calling: 'contactEditor.preferences.textFirst',
  } satisfies Record<ContactPreferencePreset, string>,
} as const;

/** The editor's root test id; its parts derive theirs (`contact-editor-done` …). */
export const CONTACT_EDITOR_TEST_ID = 'contact-editor';

/**
 * The default channel chips (`CHS`, H:3362): WhatsApp sage · Call sky · Instagram blush — the
 * design's SMS has no channel on clinozy-be (route map §4 #8).
 */
export const CONTACT_CHANNEL_STYLES: Readonly<
  Record<ContactChannel, { tone: Tone; icon: AppIcon }>
> = {
  whatsapp: { tone: 'sage', icon: WhatsAppMark },
  call: { tone: 'sky', icon: Phone },
  instagram: { tone: 'blush', icon: InstagramMark },
};
