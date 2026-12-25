import { z } from 'zod';

import { API_BASE_PATH } from '@/core/config/constants.ts';
import { apiClient } from '@/core/http/fetch-client.ts';
import { ERRORS_KEYS } from '@/lib/i18n/errors.constants.ts';
import { isHttpError } from '@/shared/errors/HttpError.ts';

/** Validates an organization in the UI shape, defaulting status and logo. */
export const organizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['active', 'suspended']).optional().default('active'),
  logoUrl: z.string().nullable().optional().default(null),
});

/** An organization the user belongs to, as the switcher and tenancy runtime use it. */
export type Organization = z.infer<typeof organizationSchema>;

/**
 * The clinic URL rule — clinozy-be's `SLUG_REGEX` (`src/shared/constants/index.ts`), kept
 * exactly the same and pinned by `my-organizations.test.ts`: letters and digits, with single
 * dashes between them — never a dash at the start or the end, never two in a row. The server
 * refuses anything else with a 400, so the form says so first.
 */
// eslint-disable-next-line security/detect-unsafe-regex -- `-` and `[a-z0-9]` are disjoint, so every run has one split: linear, no backtracking
export const ORGANIZATION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Validates the create-organization form's name and optional slug, with separate length and charset messages. */
export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, ERRORS_KEYS.frontend.organization.nameRequired)
    .max(100, ERRORS_KEYS.frontend.organization.nameTooLong),
  // Length and charset are separate rules on purpose: one regex covering both
  // answered a 60-character all-lowercase slug with "Lowercase letters,
  // numbers, and hyphens only", which is not what was wrong with it. That
  // misdirection was invisible while the field rendered no message at all.
  // Typed capitals are lowered first (the server takes only lower case), and an empty
  // URL stays allowed: clinozy-be then makes one from the name.
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(50, ERRORS_KEYS.frontend.organization.slugTooLong)
    .refine((slug) => slug === '' || ORGANIZATION_SLUG_PATTERN.test(slug), {
      message: ERRORS_KEYS.frontend.organization.slugFormat,
    })
    .optional(),
});

/** Values accepted when creating an organization: a name and an optional slug. */
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

/**
 * Rename-only. The logo is NOT settable here: `updateOrganization` forwards `name` and
 * nothing else, so a `logoUrl` accepted by this schema was silently dropped and the caller
 * still got a success. The logo goes through `useOrganizationLogo` and clinozy-be's own
 * `PUT`/`DELETE /tenancy/organization/logo`; keeping the field out means that mistake cannot
 * be made again.
 */
export const updateOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, ERRORS_KEYS.frontend.organization.nameRequired)
    .max(100, ERRORS_KEYS.frontend.organization.nameTooLong)
    .optional(),
});
/** Values accepted when renaming an organization. */
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

const BASE = API_BASE_PATH;

/** Derive a URL-safe slug from an organization name (lowercase, hyphenated). */
export function deriveOrganizationSlug(name: string): string {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-');
}

/** The slug's base for a name with no Latin letter or digit in it (a Gujarati or Arabic name). */
const FALLBACK_SLUG_BASE = 'clinic';

/** Room for the suffix inside the URL's 50 characters: a dash and four characters. */
const SLUG_BASE_MAX = 45;

/**
 * A slug for a clinic whose person named no URL: from its name, with a random suffix, so a second
 * clinic of the same name — or a second name with no Latin letter — finds a free one.
 */
function suffixedOrganizationSlug(name: string): string {
  const base = deriveOrganizationSlug(name).slice(0, SLUG_BASE_MAX).replace(/-$/, '');
  const suffix = crypto.randomUUID().slice(0, 4);
  return `${base || FALLBACK_SLUG_BASE}-${suffix}`; // NOSONAR(S6606): an empty base falls back too
}

/** Raw wire shape of one organization row (snake_case from clinozy-be). */
const organizationWireRow = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string().nullable(),
  status: z.string().optional(),
  logo_url: z.string().nullable().optional(),
});
type OrganizationWireRow = z.infer<typeof organizationWireRow>;

function toOrganization(o: OrganizationWireRow): Organization {
  return organizationSchema.parse({
    id: o.id,
    name: o.name,
    slug: o.slug ?? '',
    status: (o.status ?? 'ACTIVE').toUpperCase() === 'ACTIVE' ? 'active' : 'suspended',
    logoUrl: o.logo_url ?? null,
  });
}

/** Single-object wire mapper for create/update responses. */
function mapOrganizationWire(raw: unknown): Organization {
  return toOrganization(organizationWireRow.parse(raw));
}

/**
 * Creates an organization for the signed-in user.
 *
 * @remarks
 * With no URL asked for, none is sent: clinozy-be makes a free one from the name. A server that
 * still requires one refuses that with a 400, and the create is sent once more with a slug derived
 * from the name plus a random suffix — a slug derived here without one was sent as if chosen, so
 * the second clinic of a name got a 409 and onboarding could not finish. A 400 about something
 * else (the name) is refused again, and that answer is the one reported.
 */
export async function createOrganization(
  input: CreateOrganizationInput,
): Promise<Organization> {
  const { name, slug } = createOrganizationSchema.parse(input);
  const create = async (body: { name: string; slug?: string }): Promise<Organization> => {
    const res = await apiClient.post<unknown>(`${BASE}/tenancy/organizations`, body);
    return mapOrganizationWire(res.data);
  };
  if (slug) return create({ name, slug });
  try {
    return await create({ name });
  } catch (error) {
    if (!isHttpError(error) || error.status !== 400) throw error;
    return create({ name, slug: suffixedOrganizationSlug(name) });
  }
}

/**
 * Rename the ACTIVE organization. There is no organization id to pass: clinozy-be resolves
 * the target from the signed `org` claim in the access token (`PATCH /tenancy/organization`),
 * so a parameter here could only suggest a choice the server never offers.
 */
export async function updateOrganization(
  input: UpdateOrganizationInput,
): Promise<Organization> {
  const payload = updateOrganizationSchema.parse(input);
  const res = await apiClient.patch<unknown>(`${BASE}/tenancy/organization`, {
    ...(payload.name !== undefined ? { name: payload.name } : {}),
  });
  return mapOrganizationWire(res.data);
}
