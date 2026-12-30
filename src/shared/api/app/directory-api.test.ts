import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/core/http/api.ts', () => ({ api: { get } }));

import { fetchTeamDirectory } from './directory-api.ts';

/** One row of `GET /app/memberships`, as clinozy-be sends it. */
const ROW = {
  id: 'mem_nisha',
  user_id: 'usr_nisha',
  display_name: 'Nisha Shah',
  avatar_url: 'https://signed.test/nisha.png',
  tone: 'sage',
  role_ids: ['rol_doctor'],
  branch_ids: [],
  is_active: true,
};

describe('fetchTeamDirectory', () => {
  beforeEach(() => get.mockReset());

  it('carries each member’s photo to the pickers, chips and cards (bug 32)', async () => {
    get.mockResolvedValue({
      data: [ROW, { ...ROW, id: 'mem_riya', avatar_url: null }],
      meta: { pagination: { next: null } },
    });
    const team = await fetchTeamDirectory();
    expect(team.map((member) => member.avatarUrl)).toEqual([ROW.avatar_url, null]);
  });

  it('reads the team all the same when a row names no photo at all', async () => {
    get.mockResolvedValue({
      data: [{ ...ROW, avatar_url: undefined }],
      meta: { pagination: { next: null } },
    });
    await expect(fetchTeamDirectory()).resolves.toHaveLength(1);
  });
});
