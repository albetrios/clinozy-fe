import { RX_TEST_IDS } from '../../../prescriptions.constants.ts';

// The drawer's namespace (`patient-file`), which its keys live in.
export { RX_NS } from '../../../prescriptions.constants.ts';

/**
 * The Rx Pad's question at a save (bug 158), in {@link RX_NS}: the Pad still holds
 * lines not added to the prescription.
 */
export const RX_PAD_HOLD_KEYS = {
  /** "3 medicines in the Pad are not added yet" — plural by the readable lines. */
  title: 'rx.padHold.title',
  /** The Pad holds lines and none of them names a medicine. */
  titleUnread: 'rx.padHold.titleUnread',
  description: 'rx.padHold.description',
  descriptionUnread: 'rx.padHold.descriptionUnread',
  /** "1 line names no medicine and is not added:" — plural by those lines. */
  unreadable: 'rx.padHold.unreadable',
  /** "2 more lines, past the first 30, are not read and not added." — plural by those lines. */
  unread: 'rx.padHold.unread',
  /**
   * Not every line fits the 30 (M3): "Only 2 of them fit: … The rest stay in the Pad." — plural
   * by the lines that fit.
   */
  fitsSome: 'rx.padHold.fitsSome',
  /** None fits: the prescription is full. */
  fitsNone: 'rx.padHold.fitsNone',
  add: 'rx.padHold.add',
  /** "Add the 2 that fit" — adds them and saves nothing; plural by those lines. */
  addSome: 'rx.padHold.addSome',
  without: 'rx.padHold.without',
} as const;

/** The question's test ids: `rx-pad-hold`, `-add`, `-without`, `-unreadable`, `-unread`, `-fits`. */
export const RX_PAD_HOLD_TEST_IDS = {
  dialog: `${RX_TEST_IDS.pad}-hold`,
  add: `${RX_TEST_IDS.pad}-hold-add`,
  without: `${RX_TEST_IDS.pad}-hold-without`,
  unreadable: `${RX_TEST_IDS.pad}-hold-unreadable`,
  unread: `${RX_TEST_IDS.pad}-hold-unread`,
  fits: `${RX_TEST_IDS.pad}-hold-fits`,
} as const;
