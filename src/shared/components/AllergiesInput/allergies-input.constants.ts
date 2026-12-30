import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/** The allergies' words — the clinic shell's namespace (`app` › `allergies`), one wording for every screen. */
export const ALLERGIES_NS = I18N_NAMESPACES.app;

/** The field, its chips, the states of a file, and what the input says. */
export const ALLERGIES_KEYS = {
  /** "Allergies". */
  label: 'allergies.label',
  placeholder: 'allergies.placeholder',
  add: 'allergies.add',
  /** "Remove Penicillin". */
  remove: 'allergies.remove',
  /** Somebody asked, and there is none. */
  noneKnown: 'allergies.noneKnown',
  /** Nobody asked yet. */
  notAsked: 'allergies.notAsked',
  /** Why "No known allergies" is off beside an allergy. */
  removeFirst: 'allergies.removeFirst',
  /** A write refused because a colleague saved the patient first. */
  changed: 'allergies.changed',
  problems: {
    tooLong: 'allergies.problems.tooLong',
    tooMany: 'allergies.problems.tooMany',
  },
  /** Said to a screen reader: "Penicillin added", "Penicillin removed", "Already on the list". */
  said: {
    added: 'allergies.said.added',
    removed: 'allergies.said.removed',
    already: 'allergies.said.already',
  },
} as const;
