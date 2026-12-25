import { API_BASE_PATH } from '@/core/config/constants.ts';
import { apiClient } from '@/core/http/fetch-client.ts';
import { parseListTolerant } from '@/lib/parse-list-tolerant.ts';

import { type Session, sessionWireSchema, toSession } from './session-contracts.ts';

const SESSIONS_API = `${API_BASE_PATH}/auth/me/sessions`;

/** Fetches the signed-in user's active sessions, skipping malformed rows. */
export async function listSessions(): Promise<Session[]> {
  const res = await apiClient.get<unknown>(SESSIONS_API);
  return parseListTolerant(sessionWireSchema, res.data, 'sessions').map(toSession);
}

/** Signs out one of the user's sessions by id. */
export async function revokeSession(id: string): Promise<void> {
  await apiClient.delete<unknown>(`${SESSIONS_API}/${id}`);
}
