import type { OrganizationPermission } from '@/core/rbac/policies.ts';
import { organizationPermissionSchema } from '@/core/types/permissions.ts';
import { fetchMeContext } from '@/shared/tenancy/me-context.ts';

/*
 * The caller's own permissions: the guards read them on the first paint, so they live apart from
 * `organization-api.ts`, whose member, role and API key calls belong to later screens.
 */

const VALID_PERMISSIONS = new Set<string>(organizationPermissionSchema.options);

/** Whether this build knows the permission code. */
export function isKnownPermission(code: string): code is OrganizationPermission {
  return VALID_PERMISSIONS.has(code);
}

/**
 * Keeps only the permission codes this build knows about.
 *
 * Exported so a caller that already holds a me-context can reuse the same
 * filter instead of paying a second `me/context` round trip for it.
 */
export function toOrganizationPermissions(codes: string[]): OrganizationPermission[] {
  return codes.filter(isKnownPermission);
}

/**
 * The caller's permission codes in the active organization, filtered to the ones
 * this client knows about.
 *
 * @remarks
 * Reads `me/context` rather than a dedicated endpoint, so it shares that request's
 * cache. Codes clinozy-be returns that are not in the client's union are dropped by
 * `toOrganizationPermissions` — a newer backend never breaks an older client.
 *
 * @returns The granted codes, or an empty list outside an organization.
 */
export async function getMyPermissions(): Promise<OrganizationPermission[]> {
  const ctx = await fetchMeContext();
  return toOrganizationPermissions(ctx.myPermissions);
}
