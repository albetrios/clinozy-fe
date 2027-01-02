import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  APP_TIME_ZONE,
  getAppTimeZone,
  setAppTimeZone,
} from '@/shared/api/app/app-time-zone.ts';
import type * as ClinicApiModule from '@/shared/api/app/clinic-api.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const api = vi.hoisted(() => ({ fetchClinicProfile: vi.fn() }));
vi.mock('@/shared/api/app/clinic-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof ClinicApiModule>()),
  ...api,
}));

import { OrganizationLayout } from './OrganizationLayout.tsx';

describe('OrganizationLayout', () => {
  afterEach(() => {
    setAppTimeZone(APP_TIME_ZONE);
    useOrganizationStore.setState({ organizationId: null });
  });

  it('mounts the shared AppLayout', async () => {
    renderWithProviders(<OrganizationLayout />);
    expect(await screen.findByTestId('app-layout')).toBeInTheDocument();
  });

  it("runs every room on the clinic's own Timezone setting", async () => {
    api.fetchClinicProfile.mockResolvedValue({
      name: 'Acme Skin Clinic',
      specialties: ['skin'],
      timezone: 'Asia/Dubai',
      createdAt: '2026-10-01T04:30:00Z',
      updatedAt: '2026-10-13T04:30:00Z',
    });
    useOrganizationStore.setState({ organizationId: 'org_acme' });
    renderWithProviders(<OrganizationLayout />);
    await waitFor(() => expect(getAppTimeZone()).toBe('Asia/Dubai'));
  });
});
