import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getMyPermissions, toOrganizationPermissions } from './my-permissions-api.ts';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('@/core/http/fetch-client.ts', () => ({ apiClient: { get: getMock } }));

describe('my-permissions-api', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('toOrganizationPermissions drops codes this build does not know', () => {
    // A newer backend can grant a code this frontend has no policy for. Passing it
    // through would put an unrenderable permission into the store.
    expect(
      toOrganizationPermissions(['organization:read', 'not:a:real:permission']),
    ).toEqual(['organization:read']);
  });

  it('getMyPermissions reads the filtered codes off me/context', async () => {
    // The network fallback for when no me/context is cached — the guard chain
    // normally has one, and reads it directly (see ensurePermissionsFor).
    getMock.mockResolvedValue({
      data: {
        user: {
          id: 'usr_abcdefghij0123456789x',
          email: 'owner@example.com',
          first_name: null,
          last_name: null,
          avatar_url: null,
          status: 'ACTIVE',
          is_email_verified: true,
          is_mfa_enabled: false,
          onboarding_completed: true,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
        active_organization: null,
        active_organization_id: null,
        my_permissions: ['organization:read', 'nope:nope'],
        global_role: null,
        organizations: [],
        deployment_flags: { personal_organizations: true, team_organizations: true },
        personal_organization_id: null,
      },
    });

    expect(await getMyPermissions()).toEqual(['organization:read']);
    expect(getMock).toHaveBeenCalledWith(expect.stringContaining('/auth/me/context'));
  });
});
