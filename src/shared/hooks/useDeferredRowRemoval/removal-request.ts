import { api } from '@/core/http/api.ts';
import type { DeleteReason } from '@/shared/api/app/app-schema.ts';
import {
  deleteRole,
  leaveOrganization,
  removeMember,
  revokeInvitation,
} from '@/shared/api/organization-api.ts';
import { getAccessToken } from '@/shared/auth/token.ts';
import { isHttpError } from '@/shared/errors/HttpError.ts';

import type { RemovalKind } from './removal-notes.ts';

/** What goes, and why. */
export interface RemovalTarget {
  /** The membership or role that goes. */
  id: string;
  kind: RemovalKind;
  reason: DeleteReason;
  /** The person's own words with the reason; sent, never kept on the device. */
  note?: string;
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

/** Whether the membership or role is still in the clinic; rejects when clinozy-be does not say. */
export async function isStillThere({
  id,
  kind,
}: Pick<RemovalTarget, 'id' | 'kind'>): Promise<boolean> {
  // The clinic is open, so the person is still in it.
  if (kind === 'leave') return true;
  try {
    if (kind === 'role') {
      await api.get('/tenancy/organization/roles/{role_id}', { params: { role_id: id } });
      return true;
    }
    const { data } = await api.get('/tenancy/organization/memberships/{membership_id}', {
      params: { membership_id: id },
    });
    // An ended membership is still answered, with the time it ended.
    return !data?.ended_at;
  } catch (error) {
    if (isHttpError(error) && error.status === 404) return false;
    throw error;
  }
}

/** Gateways answer for a server that may have finished the removal all the same. */
const GATEWAY_STATUSES = new Set([502, 504]);

/** What a failed removal request means: it is done after all, refused, or nobody knows. */
export type RemovalVerdict = 'gone' | 'refused' | 'unanswered';

/**
 * Read a failed removal request.
 *
 * @remarks
 * - **404** — someone else removed them first: gone. An invitation is asked about once more: it is
 *   a 404 too when the person accepted it meanwhile, and they are then very much there.
 * - **409** — gone as well, except for a role: there it says that somebody still holds it.
 * - **401** — about the session, not the removal: the next session finishes it.
 * - **No answer, a gateway's** — unknown; asking again is safe, a second removal is a 404.
 */
export async function verdictOf(
  error: unknown,
  { id, kind }: Pick<RemovalTarget, 'id' | 'kind'>,
): Promise<RemovalVerdict> {
  if (!isHttpError(error)) return getAccessToken() === null ? 'unanswered' : 'refused';
  const { status } = error;
  if (status === 404 && kind === 'invitation') {
    const isMember = await isStillThere({ id, kind }).catch(() => false);
    return isMember ? 'refused' : 'gone';
  }
  // A success whose body broke off (below 300) has landed too.
  if (status === 404 || (status >= 200 && status < 300)) return 'gone';
  if (status === 409) return kind === 'role' ? 'refused' : 'gone';
  if (status < 400 || status === 401 || GATEWAY_STATUSES.has(status)) return 'unanswered';
  return 'refused';
}
