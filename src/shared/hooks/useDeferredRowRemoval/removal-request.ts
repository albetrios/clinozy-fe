import { api } from '@/core/http/api.ts';
import type { DeleteReason } from '@/shared/api/app/app-schema.ts';
import {
  deleteRole,
  leaveOrganization,
  removeMember,
  revokeInvitation,
} from '@/shared/api/organization-api.ts';
import { apiErrorReason, HttpError, isHttpError } from '@/shared/errors/HttpError.ts';

import type { RemovalKind, RemovalSeen } from './removal-notes.ts';

/** What goes, and why. */
export interface RemovalTarget {
  /** The membership or role that goes. */
  id: string;
  kind: RemovalKind;
  reason: DeleteReason;
  /** The person's own words with the reason; sent, never kept on the device. */
  note?: string;
  /** How it stood when the removal was confirmed. */
  seen?: RemovalSeen;
}

/**
 * Send one removal. The request leaves before this returns — a page that is going away gets no
 * later turn — and outlives its page (`keepalive`, set by the api calls).
 */
export async function sendRemoval(target: RemovalTarget): Promise<void> {
  const { id, kind, reason, note } = target;
  if (kind === 'member') await removeMember({ membershipId: id, reason, note });
  else if (kind === 'invitation') await revokeInvitation(id);
  else if (kind === 'role') await deleteRole({ roleId: id, reason, note });
  else await leaveOrganization();
}

/**
 * How a membership or role stands now, against what the person confirmed: `gone`; `same`;
 * `returned` — it did end, and the person was added again since; or `changed`, live, with no
 * telling whether it was removed and brought back or only edited.
 */
export type RemovalState = 'gone' | 'same' | 'returned' | 'changed';

/** Ask clinozy-be how the membership or role stands; rejects when it does not say. */
export async function readRemovalState({
  id,
  kind,
  seen,
}: Pick<RemovalTarget, 'id' | 'kind' | 'seen'>): Promise<RemovalState> {
  let now: { updated_at?: string; joined_at?: string | null; ended_at?: string | null };
  try {
    const { data } =
      kind === 'role'
        ? await api.get('/tenancy/organization/roles/{role_id}', {
            params: { role_id: id },
          })
        : await api.get('/tenancy/organization/memberships/{membership_id}', {
            params: { membership_id: id },
          });
    if (!data) return 'changed';
    now = data;
  } catch (error) {
    if (isHttpError(error) && error.status === 404) return 'gone';
    throw error;
  }
  // An ended membership is still answered, with the time it ended.
  if (now.ended_at) return 'gone';
  if (!seen) return 'changed';
  if (now.updated_at === seen.updatedAt) return 'same';
  const hasJoinedAnew = seen.joinedAt !== '' && (now.joined_at ?? '') !== seen.joinedAt;
  return hasJoinedAnew ? 'returned' : 'changed';
}

/**
 * Send a removal again after one that got no answer, unless the first one did its work: the person
 * may have been added again meanwhile, under the same membership id.
 *
 * @throws A `409 record_changed` when the membership or role is no longer as it was confirmed.
 */
export async function sendRemovalAgain(target: RemovalTarget): Promise<void> {
  // Only the person themselves can come back after a leave, and they are here, leaving.
  if (target.kind !== 'leave') {
    const state = await readRemovalState(target);
    if (state === 'gone' || state === 'returned') return;
    if (state === 'changed') {
      throw new HttpError('Changed since the confirm', 409, '', 'DELETE', {
        error: { reason: 'record_changed' },
      });
    }
  }
  await sendRemoval(target);
}

/** Gateways answer for a server that may have finished the removal all the same. */
const GATEWAY_STATUSES = new Set([502, 504]);

/** The 409s that are an answer: somebody holds the role; the row changed since the confirm. */
const CONFLICT_REFUSALS = new Set(['role_has_members', 'record_changed']);

/**
 * What a failed removal request means: it is done after all, refused, nobody knows, or the session
 * ended before clinozy-be looked at it.
 */
export type RemovalVerdict = 'gone' | 'refused' | 'unanswered' | 'sessionOver';

/**
 * Read a failed removal request.
 *
 * @remarks
 * - **404** — someone else removed them first: gone, and the only answer that says so. An
 *   invitation is asked about once more: it is a 404 too when the person accepted it meanwhile.
 * - **409** — busy, or an earlier request still running: ask again, except for the refusals that
 *   name their reason ({@link CONFLICT_REFUSALS}).
 * - **401, or no HTTP answer at all** — a refresh clinozy-be refused, or a token that went with a
 *   sign-out or a switch. It says nothing about the removal: the next session finishes it.
 * - **No answer, a gateway's** — unknown; ask again.
 */
export async function verdictOf(
  error: unknown,
  { id, kind }: Pick<RemovalTarget, 'id' | 'kind'>,
): Promise<RemovalVerdict> {
  if (!isHttpError(error) || error.status === 401) return 'sessionOver';
  const { status } = error;
  if (status === 404 && kind === 'invitation') {
    return readRemovalState({ id, kind }).then(
      (state) => (state === 'gone' ? 'gone' : 'refused'),
      () => 'unanswered',
    );
  }
  // A success whose body broke off (below 300) has landed too.
  if (status === 404 || (status >= 200 && status < 300)) return 'gone';
  if (status === 409) {
    return CONFLICT_REFUSALS.has(apiErrorReason(error) ?? '') ? 'refused' : 'unanswered';
  }
  return status < 400 || GATEWAY_STATUSES.has(status) ? 'unanswered' : 'refused';
}
