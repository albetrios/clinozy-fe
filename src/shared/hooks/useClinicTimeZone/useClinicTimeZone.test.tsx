import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appClockTime } from '@/shared/api/app/app-time.ts';
import {
  APP_TIME_ZONE,
  getAppTimeZone,
  rememberAppTimeZone,
  REMEMBERED_CLINIC_TIME_ZONE_KEY,
  rememberedAppTimeZone,
  setAppTimeZone,
} from '@/shared/api/app/app-time-zone.ts';
import type * as ClinicApiModule from '@/shared/api/app/clinic-api.ts';
import { type ClinicProfile, clinicQueryKeys } from '@/shared/api/app/clinic-api.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

const api = vi.hoisted(() => ({ fetchClinicProfile: vi.fn() }));
const errors = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('@/shared/errors/errorHandler.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...errors,
}));
vi.mock('@/shared/api/app/clinic-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof ClinicApiModule>()),
  ...api,
}));

import { useAppTimeZone, useAppToday, useClinicTimeZone } from './useClinicTimeZone.ts';

const profile = (timezone: string): ClinicProfile => ({
  name: 'Acme Skin Clinic',
  specialties: ['skin'],
  timezone,
  createdAt: '2026-10-01T04:30:00Z',
  updatedAt: '2026-10-13T04:30:00Z',
});

function renderWithClient<T>(
  hook: () => T,
  { strict = false }: { strict?: boolean } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  // `reactStrictMode` puts StrictMode at the root, where React mounts, unmounts and remounts.
  return { client, ...renderHook(hook, { wrapper, reactStrictMode: strict }) };
}

// 09:59 UTC: 13:59 in Dubai, 15:29 in India.
const AT = new Date('2026-10-03T09:59:00Z');

describe('useClinicTimeZone — the clinic clock follows Settings › Clinic › Timezone', () => {
  beforeEach(() => {
    api.fetchClinicProfile.mockReset();
    errors.reportError.mockReset();
    localStorage.clear();
    useOrganizationStore.setState({ organizationId: 'org_acme' });
  });
  afterEach(() => {
    act(() => {
      setAppTimeZone(APP_TIME_ZONE);
    });
  });

  it("puts the clinic's zone in force once the profile loads, for every member", async () => {
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Dubai'));
    renderWithClient(() => useClinicTimeZone());
    await waitFor(() => expect(getAppTimeZone()).toBe('Asia/Dubai'));
    expect(appClockTime(AT)).toBe('13:59');
  });

  it('keeps India time for an India clinic', async () => {
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Kolkata'));
    renderWithClient(() => useClinicTimeZone());
    await waitFor(() => expect(api.fetchClinicProfile).toHaveBeenCalled());
    expect(getAppTimeZone()).toBe('Asia/Kolkata');
    expect(appClockTime(AT)).toBe('15:29');
  });

  it('keeps the clock where it is for a zone that is not a real one, and reports it once', async () => {
    setAppTimeZone('Asia/Dubai');
    api.fetchClinicProfile.mockResolvedValue(profile('Nowhere/Atlantis'));
    const { client } = renderWithClient(() => useClinicTimeZone());
    await waitFor(() =>
      expect(client.getQueryData(clinicQueryKeys.profile('org_acme'))).toBeDefined(),
    );
    expect(getAppTimeZone()).toBe('Asia/Dubai');
    await act(() =>
      client.invalidateQueries({ queryKey: clinicQueryKeys.profile('org_acme') }),
    );
    await waitFor(() => expect(api.fetchClinicProfile).toHaveBeenCalledTimes(2));
    expect(errors.reportError).toHaveBeenCalledTimes(1);
    expect(errors.reportError).toHaveBeenCalledWith(expect.any(Error), {
      timezone: 'Nowhere/Atlantis',
    });
  });

  it('paints a clinic’s first screen on its remembered zone, before its profile loads', async () => {
    localStorage.setItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_acme`, 'Asia/Dubai');
    api.fetchClinicProfile.mockReturnValue(new Promise(() => {}));
    const seen: string[] = [];
    renderWithClient(() => {
      useClinicTimeZone();
      // What a room rendered under the layout reads on its very first render.
      seen.push(appClockTime(AT));
    });
    expect(seen[0]).toBe('13:59');
    expect(getAppTimeZone()).toBe('Asia/Dubai');
  });

  it('remembers the profile’s zone on this device, per clinic', async () => {
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Dubai'));
    renderWithClient(() => useClinicTimeZone());
    await waitFor(() =>
      expect(localStorage.getItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_acme`)).toBe(
        'Asia/Dubai',
      ),
    );
  });

  it('on a switch to another clinic, runs on its remembered zone — never India while it loads', async () => {
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Dubai'));
    const { result } = renderWithClient(() => {
      useClinicTimeZone();
      return useAppTimeZone();
    });
    await waitFor(() => expect(result.current).toBe('Asia/Dubai'));

    // The next clinic's profile is still on its way: the zone in force is kept.
    api.fetchClinicProfile.mockReturnValue(new Promise(() => {}));
    act(() => useOrganizationStore.setState({ organizationId: 'org_beta' }));
    expect(result.current).toBe('Asia/Dubai');

    // A clinic this device knows runs on its own zone at once.
    localStorage.setItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_gamma`, 'Asia/Tokyo');
    act(() => useOrganizationStore.setState({ organizationId: 'org_gamma' }));
    expect(result.current).toBe('Asia/Tokyo');
    expect(getAppTimeZone()).toBe('Asia/Tokyo');
  });

  it('reads every clinic list again when the zone really changes — not when it stays', async () => {
    localStorage.setItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_acme`, 'Asia/Kolkata');
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Kolkata'));
    const { client } = renderWithClient(() => useClinicTimeZone());
    const dayRead = ['app', 'appointments', 'org_acme', 'day', '2026-10-03'];
    const leadRead = ['app', 'leads', 'org_acme'];
    client.setQueryData(dayRead, []);
    client.setQueryData(leadRead, []);
    await waitFor(() => expect(api.fetchClinicProfile).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getAppTimeZone()).toBe('Asia/Kolkata'));
    expect(client.getQueryState(dayRead)?.isInvalidated).toBe(false);

    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Dubai'));
    await act(() =>
      client.invalidateQueries({ queryKey: clinicQueryKeys.profile('org_acme') }),
    );
    await waitFor(() => expect(getAppTimeZone()).toBe('Asia/Dubai'));
    await waitFor(() => expect(client.getQueryState(dayRead)?.isInvalidated).toBe(true));
    expect(client.getQueryState(leadRead)?.isInvalidated).toBe(true);
  });

  it('keeps the remembered zone through a StrictMode remount, and reads nothing again', async () => {
    localStorage.setItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_acme`, 'Asia/Dubai');
    let answer: (value: ClinicProfile) => void = () => {};
    api.fetchClinicProfile.mockReturnValue(
      new Promise<ClinicProfile>((resolve) => {
        answer = resolve;
      }),
    );
    const { client } = renderWithClient(() => useClinicTimeZone(), { strict: true });
    // Mounted, unmounted and mounted again: still the clinic's zone while its profile loads.
    expect(getAppTimeZone()).toBe('Asia/Dubai');
    const dayRead = ['app', 'appointments', 'org_acme', 'day', '2026-10-03'];
    client.setQueryData(dayRead, []);
    await act(async () => {
      answer(profile('Asia/Dubai'));
    });
    await waitFor(() => expect(api.fetchClinicProfile).toHaveBeenCalled());
    expect(getAppTimeZone()).toBe('Asia/Dubai');
    expect(client.getQueryState(dayRead)?.isInvalidated).toBe(false);
  });

  it('spells a remembered zone the IANA way, whatever case it was stored in', () => {
    localStorage.setItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_acme`, 'asia/dubai');
    expect(rememberedAppTimeZone('org_acme')).toBe('Asia/Dubai');
    rememberAppTimeZone('org_beta', 'ASIA/HO_CHI_MINH');
    expect(localStorage.getItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_beta`)).toBe(
      'Asia/Ho_Chi_Minh',
    );
    // India keeps its own name (V8 files it under Asia/Calcutta), so it still equals the clinic's.
    rememberAppTimeZone('org_gamma', 'asia/kolkata');
    expect(rememberedAppTimeZone('org_gamma')).toBe('Asia/Kolkata');
    localStorage.setItem(
      `${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_delta`,
      'Nowhere/Atlantis',
    );
    expect(rememberedAppTimeZone('org_delta')).toBeNull();
  });

  it("reads again only this clinic's lists when its zone changes — never another clinic's", async () => {
    localStorage.setItem(`${REMEMBERED_CLINIC_TIME_ZONE_KEY}:org_acme`, 'Asia/Kolkata');
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Dubai'));
    const { client } = renderWithClient(() => useClinicTimeZone());
    const ours = ['app', 'appointments', 'org_acme', 'day', '2026-10-03'];
    const nested = ['app', 'branches', 'places', 'org_acme'];
    const theirs = ['app', 'appointments', 'org_other', 'day', '2026-10-03'];
    for (const key of [ours, nested, theirs]) client.setQueryData(key, []);
    await waitFor(() => expect(client.getQueryState(ours)?.isInvalidated).toBe(true));
    expect(client.getQueryState(nested)?.isInvalidated).toBe(true);
    expect(client.getQueryState(theirs)?.isInvalidated).toBe(false);
  });

  it('keeps one "today" that moves with the clinic zone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-03T18:00:00Z'));
    try {
      const { result } = renderWithClient(() => useAppToday());
      // 18:00 UTC is 23:30 on the 3rd in India, 22:00 on the 3rd in Dubai, 03:00 on the 4th in Tokyo.
      expect(result.current).toBe('2026-10-03');
      act(() => {
        setAppTimeZone('Asia/Tokyo');
      });
      expect(result.current).toBe('2026-10-04');
    } finally {
      vi.useRealTimers();
    }
  });

  it('follows a zone changed in Settings without a reload, and re-renders its readers', async () => {
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Kolkata'));
    const { client, result } = renderWithClient(() => {
      useClinicTimeZone();
      return useAppTimeZone();
    });
    await waitFor(() => expect(api.fetchClinicProfile).toHaveBeenCalledTimes(1));
    expect(result.current).toBe('Asia/Kolkata');

    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Dubai'));
    await act(() =>
      client.invalidateQueries({ queryKey: clinicQueryKeys.profile('org_acme') }),
    );
    await waitFor(() => expect(result.current).toBe('Asia/Dubai'));
    expect(getAppTimeZone()).toBe('Asia/Dubai');
  });

  it('goes back to the default when the clinic area is left', async () => {
    api.fetchClinicProfile.mockResolvedValue(profile('Asia/Dubai'));
    const { unmount } = renderWithClient(() => useClinicTimeZone());
    await waitFor(() => expect(getAppTimeZone()).toBe('Asia/Dubai'));
    unmount();
    expect(getAppTimeZone()).toBe(APP_TIME_ZONE);
  });
});
