import { rxDaysIn, rxNoteBeyondDays } from '@/shared/api/app/rx-days.ts';

import { rxDoseOf, type RxFormLine } from './rx-form.ts';

/*
 * "What the patient reads" (feat-prescription-composer KICKOFF §6.5): a line
 * in plain words — "1 in the morning + 1 at night · After meal · Scalp ·
 * 10 days · 20 in all" — read from the row's values. Pure: the sidekick puts
 * it in the drawer's words (`use-rx-plain.ts`).
 */

/** A time of day a tap dose names. */
type RxPlainTime = 'morning' | 'afternoon' | 'night';

/** One line, read for the patient. */
export interface RxPlainLine {
  /** Each time of day with its count, in the day's order; `sos` when only as needed. */
  doses: readonly { time: RxPlainTime; count: number }[] | 'sos';
  /** The row's timing value (`after`, `night`, `text:…`), or ''. */
  when: string;
  /** The row's place value (`scalp`, `text:…`), or ''. */
  where: string;
  /** The line's days, else the days its note names, or null. */
  days: number | null;
  qty: number;
  /** The note past its days ("10 days, apply thin layer" → "apply thin layer"), or ''. */
  note: string;
}

const TIMES: readonly RxPlainTime[] = ['morning', 'afternoon', 'night'];

/**
 * A timing that only repeats the doses — "1 at night" with "Night", "1 in
 * the morning" with "Morning" — says nothing more, so it is left out.
 */
function echoesDoses(when: string, doses: RxPlainLine['doses']): boolean {
  if (doses === 'sos' || doses.length !== 1) return false;
  return doses[0]?.time === when;
}

/** A row read for the patient: its doses, timing, place, days, quantity and the rest of its note. */
export function rxPlainLine(
  line: Pick<RxFormLine, 'dose' | 'when' | 'where' | 'days' | 'qty' | 'remarks'>,
): RxPlainLine {
  const dose = rxDoseOf(line.dose);
  let doses: RxPlainLine['doses'] = [];
  if (dose === 'sos') doses = 'sos';
  else if (dose) {
    doses = TIMES.map((time, index) => ({ time, count: dose[index] ?? 0 })).filter(
      (entry) => entry.count > 0,
    );
  }
  return {
    doses,
    when: echoesDoses(line.when, doses) ? '' : line.when,
    where: line.where,
    days: line.days ?? rxDaysIn(line.remarks),
    qty: line.qty,
    note: rxNoteBeyondDays(line.remarks),
  };
}
