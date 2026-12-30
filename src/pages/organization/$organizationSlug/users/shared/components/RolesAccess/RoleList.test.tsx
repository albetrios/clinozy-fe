import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import { teamMemberOf } from '@/shared/api/app/users-api.ts';
import { member, PLATFORM_ROLES } from '@/tests/utils/team-doubles.ts';

import { RoleList } from './RoleList.tsx';

describe('RoleList', () => {
  it('shows each holder’s photo, and the letters of one without (bug 32)', async () => {
    const role = PLATFORM_ROLES.doctor;
    const holders = [
      member('nisha', 'nisha@clinic.com', role, {
        name: 'Nisha Shah',
        avatarUrl: 'https://signed.test/nisha.png',
      }),
      member('riya', 'riya@clinic.com', role, { name: 'Riya Patel' }),
    ].map((each) => teamMemberOf(each, null));
    const { container } = render(
      <RoleList
        items={[{ role, label: 'Doctor', holders }]}
        selected={undefined}
        onSelect={vi.fn()}
      />,
    );
    const photos = screen.getAllByTestId('person-avatar-photo');
    expect(photos.map((photo) => photo.getAttribute('src'))).toEqual([
      'https://signed.test/nisha.png',
    ]);
    expect(screen.getByText('RP')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
