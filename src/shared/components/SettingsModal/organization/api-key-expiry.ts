/**
 * Whether a key's expiry has passed at `now` (epoch ms): clinozy-be then refuses every request
 * made with it, so its row says "expired" and offers only Revoke.
 */
export function isApiKeyExpired(key: { expiresAt?: string }, now: number): boolean {
  return key.expiresAt !== undefined && Date.parse(key.expiresAt) <= now;
}
