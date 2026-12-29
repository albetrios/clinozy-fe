import { queryClient } from '@/core/http/queryClient.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { notify } from '@/shared/notify/index.ts';

import { SEND_WITHIN_MS } from './pending-removals.ts';
import { claimRemoval } from './removal-lock.ts';
import { clearRemovalNote, readRemovalNotes, type RemovalNote } from './removal-notes.ts';
import { isStillThere, sendRemoval, verdictOf } from './removal-request.ts';

/**
 * What became of a noted removal: `finished` here, `gone` before we asked, `missed` — it did not
 * go through and is not sent any more — or `open`, still nobody's answer.
 */
type Outcome = 'finished' | 'gone' | 'missed' | 'open';

/** Send a removal confirmed moments ago. */
async function finish(note: RemovalNote): Promise<Outcome> {
  // The typed note is never kept on the device, and "other" is refused without one.
  const words =
    note.reason === 'other'
      ? i18n.t(ERRORS_KEYS.toast.removalNoteLost, { ns: ERRORS_NS })
      : undefined;
  try {
    await sendRemoval({ ...note, note: words });
    return 'finished';
  } catch (error) {
    const verdict = await verdictOf(error, note);
    if (verdict === 'unanswered') return 'open';
    return verdict === 'gone' ? 'gone' : 'missed';
  }
}

/** An older one is only looked at: most did go through, their page was just gone by then. */
async function lookUp(note: RemovalNote): Promise<Outcome> {
  try {
    return (await isStillThere(note)) ? 'missed' : 'gone';
  } catch {
    return 'open';
  }
}

async function settleNote(note: RemovalNote): Promise<Outcome> {
  // Another tab may have settled it while this one waited for its turn.
  const isOpen = readRemovalNotes(note).some(({ id }) => id === note.id);
  if (!isOpen) return 'gone';
  const age = Date.now() - note.at;
  const isRecent = age >= 0 && age < SEND_WITHIN_MS;
  const outcome = isRecent ? await finish(note) : await lookUp(note);
  if (outcome !== 'open') clearRemovalNote(note.id);
  return outcome;
}

/**
 * Finish what this person confirmed in this clinic and no page ever got an answer for: the browser
 * died, there was no internet, the tab was closed.
 *
 * @remarks
 * Confirmed less than {@link SEND_WITHIN_MS} ago it is sent, and one message says so; a person who
 * is gone already needs no message. Older, nothing is sent — someone may have brought the person
 * back — and one message says that a removal did not go through, if they are in fact still there.
 * A removal another open tab still has behind its Undo is left to that tab.
 *
 * @param onLeft - The person's own leave was finished: the session must move off this clinic.
 */
export async function resumeRemovals({
  organizationId,
  userId,
  onLeft,
}: Pick<RemovalNote, 'organizationId' | 'userId'> & {
  onLeft: () => Promise<void>;
}): Promise<void> {
  const notes = readRemovalNotes({ organizationId, userId });
  const outcomes = await Promise.all(
    notes.map((note) => claimRemoval(note, () => settleNote(note))),
  );
  const has = (outcome: Outcome) => outcomes.includes(outcome);
  const say = (key: string) => i18n.t(key, { ns: ERRORS_NS });
  if (has('missed')) {
    notify.warning(say(ERRORS_KEYS.toast.removalMissed), {
      id: 'removal-missed',
      duration: Infinity,
    });
  }
  if (!has('finished')) return;
  notify.success(say(ERRORS_KEYS.toast.removalFinished), { id: 'removal-finished' });
  const hasLeft = notes.some(
    (note, index) => note.kind === 'leave' && outcomes[index] === 'finished',
  );
  if (hasLeft) {
    await onLeft();
    return;
  }
  for (const queryKey of [
    orgQueryKeys.members(organizationId),
    orgQueryKeys.roles(organizationId),
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}
