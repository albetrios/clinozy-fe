import { queryClient } from '@/core/http/queryClient.ts';
import { ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { notify } from '@/shared/notify/index.ts';

import { SEND_WITHIN_MS } from './pending-removals.ts';
import { claimRemoval } from './removal-lock.ts';
import { clearRemovalNote, readRemovalNotes, type RemovalNote } from './removal-notes.ts';
import { readRemovalState, sendRemoval, verdictOf } from './removal-request.ts';

/** Only here, so not in `ERRORS_KEYS`, which every first paint loads. */
const REMOVAL_KEYS = {
  /** A removal an earlier page never got an answer for, sent now. */
  finished: 'toast.removalFinished',
  /** One from longer ago, not sent any more. */
  missed: 'toast.removalMissed',
  /** Stands in for the note typed with "other", which is never kept on the device. */
  noteLost: 'toast.removalNoteLost',
} as const;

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
      ? i18n.t(REMOVAL_KEYS.noteLost, { ns: ERRORS_NS })
      : undefined;
  try {
    await sendRemoval({ ...note, note: words });
    return 'finished';
  } catch (error) {
    const verdict = await verdictOf(error, note);
    if (verdict === 'gone') return 'gone';
    return verdict === 'refused' ? 'missed' : 'open';
  }
}

/** Look first, always: a page that was gone never heard that its removal went through. */
async function settleNote(note: RemovalNote): Promise<Outcome> {
  // Another tab may have settled it while this one waited for its turn.
  if (!readRemovalNotes(note).some(({ id }) => id === note.id)) return 'gone';
  try {
    const state = await readRemovalState(note);
    if (state === 'gone' || state === 'returned') return 'gone';
    const age = Date.now() - note.at;
    const isRecent = age >= 0 && age < SEND_WITHIN_MS;
    // Sent only when it is still what the person confirmed, whatever the device's clock says.
    return state === 'same' && isRecent ? await finish(note) : 'missed';
  } catch (error) {
    // A refused look says that the person may not look: only they can tell what became of it.
    return (await verdictOf(error, note)) === 'refused' ? 'missed' : 'open';
  }
}

/** Settle one note, unless another tab has the removal in hand; forget it once it is settled. */
async function resume(note: RemovalNote): Promise<Outcome> {
  const outcome =
    (await claimRemoval(note, async () => {
      const settled = await settleNote(note);
      if (settled !== 'open') clearRemovalNote(note.id);
      return settled;
    })) ?? 'open';
  return outcome;
}

/**
 * Finish what this person confirmed in this clinic and no page ever got an answer for: the browser
 * died, there was no internet, the tab was closed.
 *
 * @remarks
 * Each is looked up first. Gone already, or added again since: nothing to do, nothing to say. Still
 * exactly as it was confirmed, less than {@link SEND_WITHIN_MS} ago: it is sent, and one message says
 * so. Older, or changed since: nothing is sent — someone may have brought the person back — and one
 * message says that a removal did not go through. A leave goes last: after it nothing else can be
 * removed here, so it waits while another one is still open. A removal another open tab still has behind its Undo is left to that tab.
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
  const leaves = notes.filter(({ kind }) => kind === 'leave');
  const outcomes = await Promise.all(
    notes.filter(({ kind }) => kind !== 'leave').map(resume),
  );
  let hasLeft = false;
  if (!outcomes.includes('open')) {
    for (const leave of leaves) {
      const outcome = await resume(leave);
      outcomes.push(outcome);
      hasLeft ||= outcome === 'finished';
    }
  }
  const has = (outcome: Outcome) => outcomes.includes(outcome);
  const say = (key: string) => i18n.t(key, { ns: ERRORS_NS });
  if (has('missed')) {
    notify.warning(say(REMOVAL_KEYS.missed), {
      id: 'removal-missed',
      duration: Infinity,
    });
  }
  if (!has('finished')) return;
  notify.success(say(REMOVAL_KEYS.finished), { id: 'removal-finished' });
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
