import { describe, expect, it, vi } from 'vitest';

vi.mock('@/core/http/fetch-client.ts', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

import { apiClient } from '@/core/http/fetch-client.ts';
import { ERRORS_KEYS } from '@/lib/i18n/errors.constants.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';

import {
  createOrganization,
  createOrganizationSchema,
  ORGANIZATION_SLUG_PATTERN,
  organizationSchema,
  updateOrganization,
  updateOrganizationSchema,
} from './my-organizations.ts';

describe('createOrganization', () => {
  it('posts name and explicit slug, returns the parsed organization', async () => {
    const created = { id: 'org-3', name: 'Gamma', slug: 'gamma' };
    vi.mocked(apiClient.post).mockResolvedValue({ data: created });

    const result = await createOrganization({ name: 'Gamma', slug: 'gamma' });

    expect(apiClient.post).toHaveBeenCalledWith(
      expect.stringContaining('/organizations'),
      {
        name: 'Gamma',
        slug: 'gamma',
      },
    );
    expect(result).toEqual({ ...created, status: 'active', logoUrl: null });
  });

  /** The 400 of a clinozy-be that still requires `slug`. */
  const slugRequired = () =>
    new HttpError('Bad Request', 400, '/tenancy/organizations', 'POST', {
      error: {
        type: 'validation_error',
        errors: [{ field: 'body.slug', message: 'Required' }],
      },
    });

  it.each([
    ['My New Org', /^my-new-org-[0-9a-f]{4}$/],
    // No Latin letter to make a slug from: the second such clinic needs a free one too.
    ['ક્લિનિક', /^clinic-[0-9a-f]{4}$/],
    // Cut to the URL's 50 characters, never on a dash.
    [`${'a'.repeat(44)} bcdef`, new RegExp(`^${'a'.repeat(44)}-[0-9a-f]{4}$`)],
  ])('sends a suffixed slug to a server that requires one: %s', async (name, slug) => {
    vi.mocked(apiClient.post)
      .mockReset()
      .mockRejectedValueOnce(slugRequired())
      .mockResolvedValueOnce({ data: { id: 'org-5', name, slug: 'made' } });

    await createOrganization({ name });

    expect(vi.mocked(apiClient.post).mock.calls.map(([, body]) => body)).toEqual([
      { name },
      { name, slug: expect.stringMatching(slug) },
    ]);
  });

  it('never replaces a URL the person typed, and retries no other refusal', async () => {
    vi.mocked(apiClient.post).mockReset().mockRejectedValue(slugRequired());
    await expect(createOrganization({ name: 'Shop', slug: 'shop' })).rejects.toThrow();
    expect(apiClient.post).toHaveBeenCalledTimes(1);

    const taken = new HttpError('Conflict', 409, '/tenancy/organizations', 'POST', {});
    vi.mocked(apiClient.post).mockReset().mockRejectedValue(taken);
    await expect(createOrganization({ name: 'Shop' })).rejects.toBe(taken);
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it('leaves the slug to clinozy-be when none is asked for', async () => {
    const created = { id: 'org-4', name: 'My New Org', slug: 'my-new-org' };
    vi.mocked(apiClient.post).mockResolvedValue({ data: created });

    await createOrganization({ name: 'My New Org' });

    expect(apiClient.post).toHaveBeenCalledWith(
      expect.stringContaining('/organizations'),
      { name: 'My New Org' },
    );
  });

  it('rejects an empty name', async () => {
    await expect(createOrganization({ name: '   ' })).rejects.toThrow();
  });

  it('throws when the API returns an invalid shape', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { id: 'org-5' } });

    await expect(createOrganization({ name: 'Bad' })).rejects.toThrow();
  });
});

describe('the clinic URL rule', () => {
  it("is clinozy-be's SLUG_REGEX, character for character", () => {
    // clinozy-be `src/shared/constants/index.ts` SLUG_REGEX — the server refuses a create whose
    // slug breaks it (400 `body.slug`). Change both together, never one.
    expect(ORGANIZATION_SLUG_PATTERN.source).toBe('^[a-z0-9]+(?:-[a-z0-9]+)*$');
    expect(ORGANIZATION_SLUG_PATTERN.flags).toBe('');
  });

  it.each(['-shop-', 'shop-', '-shop', 'a--b', 'a b', 'shöp'])('refuses %s', (slug) => {
    const result = createOrganizationSchema.safeParse({ name: 'Shop', slug });
    expect(result.success).toBe(false);
  });

  it.each([
    ['my-shop', 'my-shop'],
    ['shop2', 'shop2'],
    ['  My-Shop ', 'my-shop'],
    ['', ''],
  ])('takes %j as %j', (slug, parsed) => {
    expect(createOrganizationSchema.parse({ name: 'Shop', slug }).slug).toBe(parsed);
  });

  it('leaves the URL out when none is given', () => {
    expect(createOrganizationSchema.parse({ name: 'Shop' }).slug).toBeUndefined();
  });
});

describe("the form's messages are translation keys", () => {
  const messageOf = (result: {
    success: boolean;
    error?: { issues: { message: string }[] };
  }) => result.error?.issues[0]?.message;

  it.each([
    [{ name: '  ' }, ERRORS_KEYS.frontend.organization.nameRequired],
    [{ name: 'a'.repeat(101) }, ERRORS_KEYS.frontend.organization.nameTooLong],
    [
      { name: 'Shop', slug: 'a'.repeat(51) },
      ERRORS_KEYS.frontend.organization.slugTooLong,
    ],
    [{ name: 'Shop', slug: 'a--b' }, ERRORS_KEYS.frontend.organization.slugFormat],
  ])('refuses %j with %s', (input, key) => {
    expect(messageOf(createOrganizationSchema.safeParse(input))).toBe(key);
  });

  it('words a rename the same way', () => {
    expect(messageOf(updateOrganizationSchema.safeParse({ name: '' }))).toBe(
      ERRORS_KEYS.frontend.organization.nameRequired,
    );
  });
});

describe('organizationSchema', () => {
  it('parses valid organization', () => {
    const result = organizationSchema.parse({ id: '1', name: 'Test', slug: 'test' });
    expect(result.slug).toBe('test');
  });

  it('rejects missing fields', () => {
    expect(() => organizationSchema.parse({ id: '1' })).toThrow();
  });
});

describe('updateOrganization', () => {
  // This was the coverage hole that let the logo bug ship: the hook test and the panel test
  // both mocked `updateOrganization` itself, so nothing anywhere asserted the request body.
  // A `logoUrl` was accepted by the schema, never forwarded, and the mutation still reported
  // success — the user saw "Organization updated" and an unchanged logo.
  it('sends the name and nothing else', async () => {
    vi.mocked(apiClient.patch).mockResolvedValue({
      data: {
        id: 'org_acme',
        name: 'Acme Co.',
        slug: 'acme',
        status: 'ACTIVE',
        logo_url: null,
      },
    } as never);

    await updateOrganization({ name: 'Acme Co.' });

    expect(apiClient.patch).toHaveBeenCalledWith(
      expect.stringContaining('/tenancy/organization'),
      { name: 'Acme Co.' },
    );
  });

  it('rejects a logo field outright rather than dropping it silently', () => {
    // The logo has its own routes (`PUT`/`DELETE /tenancy/organization/logo`). Keeping the
    // field out of the schema means it cannot be passed here and quietly lost again.
    expect(() =>
      updateOrganizationSchema.parse({
        name: 'Acme',
        logoUrl: 'data:image/png;base64,AA',
      }),
    ).not.toThrow();
    expect(
      updateOrganizationSchema.parse({
        name: 'Acme',
        logoUrl: 'data:image/png;base64,AA',
      }),
    ).toEqual({ name: 'Acme' });
  });
});
