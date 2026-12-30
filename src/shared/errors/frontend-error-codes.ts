/** Stable machine codes for frontend-thrown errors (client guards + auth UI). */
export const FRONTEND_ERROR_CODES = {
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_MFA_UNSUPPORTED: 'AUTH_MFA_UNSUPPORTED',
  AUTH_OAUTH_NO_REDIRECT: 'AUTH_OAUTH_NO_REDIRECT',
  AUTH_PASSKEY_ALREADY_REGISTERED: 'AUTH_PASSKEY_ALREADY_REGISTERED',
  AUTH_PASSKEY_CANCELLED: 'AUTH_PASSKEY_CANCELLED',
  AUTH_PASSKEY_UNAVAILABLE: 'AUTH_PASSKEY_UNAVAILABLE',
  INVITE_INVALID_OR_EXPIRED: 'INVITE_INVALID_OR_EXPIRED',
  MEMBER_ROLE_REQUIRED: 'MEMBER_ROLE_REQUIRED',
  /**
   * A switch into a clinic the person's own list marks suspended, refused — the organization
   * shell renders the suspended page for it, never a 404 (`app/guards/route-guards.ts`).
   */
  ORGANIZATION_SUSPENDED: 'ORGANIZATION_SUSPENDED',
  /** A write tried while the browser was offline: it never left, so nothing was saved. */
  REQUEST_NOT_SENT: 'REQUEST_NOT_SENT',
  /** The stored bytes are not what the file's name and type say (a text file named .jpg). */
  UPLOAD_CONTENT_MISMATCH: 'UPLOAD_CONTENT_MISMATCH',
  UPLOAD_EMPTY: 'UPLOAD_EMPTY',
  UPLOAD_INVALID_FILE_NAME: 'UPLOAD_INVALID_FILE_NAME',
  /** The name's ending is not one of its type's. */
  UPLOAD_NAME_ENDING: 'UPLOAD_NAME_ENDING',
  UPLOAD_NOT_CONFIRMED: 'UPLOAD_NOT_CONFIRMED',
  UPLOAD_STORAGE_REJECTED: 'UPLOAD_STORAGE_REJECTED',
  UPLOAD_STORAGE_UNREACHABLE: 'UPLOAD_STORAGE_UNREACHABLE',
  UPLOAD_TOO_LARGE: 'UPLOAD_TOO_LARGE',
  /** The server's cap on uploads started and not confirmed yet; it frees itself. */
  UPLOAD_TOO_MANY_WAITING: 'UPLOAD_TOO_MANY_WAITING',
  UPLOAD_TYPE_NOT_ALLOWED: 'UPLOAD_TYPE_NOT_ALLOWED',
  VIEW_AS_READ_ONLY: 'VIEW_AS_READ_ONLY',
  /** A request whose token a workspace switch retired before it was answered (E-1). */
  WORKSPACE_SWITCHED: 'WORKSPACE_SWITCHED',
} as const;
