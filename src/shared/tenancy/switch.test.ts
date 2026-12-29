import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@/core/http/queryClient.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import {
  type MeContext,
  meContextQueryKey,
  type OrganizationSummary,
} from './me-context.ts';
import { myOrganizationsQueryKey } from './my-organization-summaries.ts';
import { deriveOrgContext } from './organization-context.ts';
import type * as SessionContextModule from './session-context.ts';

const {
  postMock,
  setAccessTokenMock,
  getAccessTokenMock,
  captureMock,
  settleRefreshMock,
  refreshMock,
  hydrateMock,
} = vi.hoisted(() => ({
  postMock: vi.fn(),
  setAccessTokenMock: vi.fn(),
  getAccessTokenMock: vi.fn<() => string | null>(() => null),
  captureMock: vi.fn(),
  settleRefreshMock: vi.fn(),
  refreshMock: vi.fn(),
  hydrateMock: vi.fn(),
}));
vi.mock('@/core/http/fetch-client.ts', () => ({ apiClient: { post: postMock } }));
vi.mock('@/shared/auth/token.ts', () => ({
  setAccessToken: setAccessTokenMock,
  getAccessToken: getAccessTokenMock,
}));
vi.mock('@/shared/auth/refresh-timer.ts', () => ({ scheduleTokenRefresh: vi.fn() }));
vi.mock('@/shared/auth/service.ts', () => ({
  settleInFlightRefresh: settleRefreshMock,
  refreshAccessToken: refreshMock,
}));
vi.mock('@/shared/analytics/capture.ts', () => ({ captureAnalyticsEvent: captureMock }));
// Only the read of me/context is stubbed: dropping the context stays real.
vi.mock('./session-context.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionContextModule>()),
  hydrateSessionContext: hydrateMock,
}));

import { guardUnsentWork } from './guard-unsent-work.ts';
import {
  renewSessionAfterLeaving,
  switchInFlightTo,
  switchToOrganization,
  switchToPersonal,
} from './switch.ts';
import { unsentWork } from './unsent-work.ts';

const TEAM_ID = 'org_abcdefghij0123456789x';
const PERSONAL_ID = 'org_personalij0123456789x';
const TS = '2026-01-01T00:00:00.000Z';

/**
 * The organization list is its own cache, not part of the context, and a switch
 * must leave it alone: which row is active is derived from the org store when
 * the list is read. These rows seed it.
 */
const BASE_ORGS: OrganizationSummary[] = [
  {
    id: TEAM_ID,
    name: 'Acme',
    slug: 'acme',
    type: 'TEAM',
    status: 'ACTIVE',
    logoUrl: null,
    createdAt: TS,
    updatedAt: TS,
  },
  {
    id: PERSONAL_ID,
    name: 'Personal',
    slug: null,
    type: 'PERSONAL',
    status: 'ACTIVE',
    logoUrl: null,
    createdAt: TS,
    updatedAt: TS,
  },
];

const BASE_CTX: MeContext = {
  user: {
    id: 'usr_abcdefghij0123456789x',
    email: 'ada@acme.test',
    isEmailVerified: true,
    isMfaEnabled: false,
    firstName: 'Ada',
    lastName: null,
    avatarUrl: null,
    status: 'ACTIVE',
    createdAt: TS,
    updatedAt: TS,
  },
  activeOrganization: {
    id: TEAM_ID,
    name: 'Acme',
    slug: 'acme',
    type: 'TEAM',
    status: 'ACTIVE',
    logoUrl: null,
    createdAt: TS,
    updatedAt: TS,
  },
  myPermissions: ['membership:update'],
  globalRole: null,
  deploymentFlags: { personalOrganizations: true, teamOrganizations: true },
  personalOrganizationId: PERSONAL_ID,
};

const PERSONAL_WIRE = {
  id: PERSONAL_ID,
  name: 'Personal',
  slug: null,
  type: 'PERSONAL',
  status: 'ACTIVE',
  logo_url: null,
  created_at: TS,
  updated_at: TS,
};

/** The team's patients — the workspace being left — keyed under its id. */
const TEAM_PATIENTS = ['app', 'patients', TEAM_ID, 'list'] as const;

/** A read of the team's patients that answers only when told to. */
function startTeamRead(): (rows: string[]) => void {
  let answer: (rows: string[]) => void = (_rows) => undefined;
  void queryClient
    .fetchQuery({
      queryKey: TEAM_PATIENTS,
      queryFn: () =>
        new Promise<string[]>((resolve) => {
          answer = resolve;
        }),
    })
    .catch(() => undefined);
  return (rows) => answer(rows);
}

beforeEach(() => {
  postMock.mockReset();
  setAccessTokenMock.mockReset();
  captureMock.mockReset();
  settleRefreshMock.mockReset();
  settleRefreshMock.mockResolvedValue(undefined);
  useOrganizationStore.getState().clearOrganization();
  queryClient.setQueryData(meContextQueryKey, structuredClone(BASE_CTX));
  queryClient.setQueryData(myOrganizationsQueryKey, structuredClone(BASE_ORGS));
});

afterEach(() => {
  delete unsentWork.sendHeld;
  queryClient.clear();
});

describe('tenancy/switch', () => {
  /*
   * clinozy-be keeps one live access token per session: a refresh and a switch each retire the
   * token before them. A switch sent while a refresh was in flight could be answered first, and
   * the refresh's answer then put its own token — minted for the workspace being left — back.
   */
  it('waits for a refresh in flight before it sends the switch', async () => {
    let finishRefresh: () => void = () => undefined;
    settleRefreshMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finishRefresh = resolve;
      }),
    );
    postMock.mockResolvedValue({
      data: {
        access_token: 'switched_tok',
        active_organization: PERSONAL_WIRE,
        my_permissions: [],
        global_role: null,
      },
    });

    const switching = switchToPersonal();
    await Promise.resolve();
    await Promise.resolve();
    expect(postMock).not.toHaveBeenCalled();

    finishRefresh();
    await switching;
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(setAccessTokenMock).toHaveBeenCalledWith('switched_tok');
  });

  it('re-mints the token + applies the inline delta (live switch-to-personal)', async () => {
    postMock.mockResolvedValue({
      data: {
        access_token: 'new_tok',
        active_organization: PERSONAL_WIRE,
        my_permissions: ['organization:read'],
        global_role: null,
      },
    });

    const orgsBefore = queryClient.getQueryData(myOrganizationsQueryKey);

    const result = await switchToPersonal();

    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/switch-to-personal'),
      {},
    );
    expect(setAccessTokenMock).toHaveBeenCalledWith('new_tok');
    expect(result?.activeOrganization?.id).toBe(PERSONAL_ID);
    expect(result?.myPermissions).toEqual(['organization:read']);
    // A switch changes which organization is active, not who belongs to what:
    // the list cache is left exactly as it was. Readers take "active" from the
    // org store, asserted below.
    expect(queryClient.getQueryData(myOrganizationsQueryKey)).toBe(orgsBefore);
    // user is stable across a switch
    expect(result?.user.email).toBe('ada@acme.test');
    // org store is derived from the switched context
    expect(useOrganizationStore.getState().organizationType).toBe('PERSONAL');
    expect(useOrganizationStore.getState().organizationId).toBe(PERSONAL_ID);
    // analytics fires with the personal target.
    expect(captureMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ target_type: 'PERSONAL', switch_target: 'personal' }),
    );
  });

  it('skips the POST when the caller has no personal organization (would 404)', async () => {
    // Personal orgs enabled for the deployment, but this user has none provisioned
    // (clinozy-be provisions best-effort) → me/context reports `personalOrganizationId:
    // null`. Firing switch-to-personal here would 404 on the server, so short-circuit.
    queryClient.setQueryData(meContextQueryKey, {
      ...structuredClone(BASE_CTX),
      personalOrganizationId: null,
    });

    const result = await switchToPersonal();

    expect(result).toBeUndefined();
    expect(postMock).not.toHaveBeenCalled();
    expect(setAccessTokenMock).not.toHaveBeenCalled();
    expect(captureMock).not.toHaveBeenCalled();
  });

  it('switches org context, derives the store, applies the role + analytics (live)', async () => {
    postMock.mockResolvedValue({
      data: {
        access_token: 't2',
        active_organization: {
          ...PERSONAL_WIRE,
          id: TEAM_ID,
          type: 'TEAM',
          slug: 'acme',
        },
        my_permissions: ['membership:update'],
        global_role: 'super_admin',
      },
    });

    const result = await switchToOrganization(TEAM_ID);

    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/switch-to-organization'),
      { organization_id: TEAM_ID },
    );
    // The `if (result)` block ran: deriveOrgContext synced the store to the team.
    expect(useOrganizationStore.getState().organizationType).toBe('TEAM');
    expect(useOrganizationStore.getState().organizationId).toBe(TEAM_ID);
    // global_role is applied via the `??` fallback (a `&&` mutant would null it).
    expect(result?.globalRole).toBe('super_admin');
    // analytics fires with the org id + resolved type.
    expect(captureMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        target_organization_id: TEAM_ID,
        target_type: 'TEAM',
        switch_target: 'organization',
      }),
    );
  });

  it('keeps each org cache isolated and intact across a switch (#4 — instant switch-back)', async () => {
    // Seed the org we are leaving. Keys carry the org id, so they belong to it
    // alone and must SURVIVE the switch — that is what makes switching back
    // instant. The new org reads a different (here empty) key.
    queryClient.setQueryData(orgQueryKeys.members(TEAM_ID), [{ id: 'm_team' }]);
    queryClient.setQueryData(billingQueryKeys.activeSubscription(TEAM_ID), {
      id: 'sub_team',
    });

    postMock.mockResolvedValue({
      data: {
        access_token: 't3',
        active_organization: PERSONAL_WIRE,
        my_permissions: [],
        global_role: null,
      },
    });

    await switchToPersonal();

    // The left org's data is NOT purged — switching back serves it from cache.
    expect(queryClient.getQueryData(orgQueryKeys.members(TEAM_ID))).toEqual([
      { id: 'm_team' },
    ]);
    expect(
      queryClient.getQueryData(billingQueryKeys.activeSubscription(TEAM_ID)),
    ).toEqual({ id: 'sub_team' });
    // The new scope is a structurally distinct key — no cross-tenant bleed.
    expect(queryClient.getQueryData(orgQueryKeys.members(PERSONAL_ID))).toBeUndefined();
    // me-context is still updated by the switch.
    expect(queryClient.getQueryData(meContextQueryKey)).toBeDefined();
  });

  it('never lets two tenants share a cache entry (structural key isolation)', async () => {
    queryClient.setQueryData(orgQueryKeys.members('org_a'), [{ id: 'a' }]);
    queryClient.setQueryData(orgQueryKeys.members('org_b'), [{ id: 'b' }]);

    postMock.mockResolvedValue({
      data: {
        access_token: 't4',
        active_organization: { ...PERSONAL_WIRE, id: TEAM_ID },
        my_permissions: [],
        global_role: null,
      },
    });

    await switchToOrganization(TEAM_ID);

    // Each org keeps its own rows regardless of the active org.
    expect(queryClient.getQueryData(orgQueryKeys.members('org_a'))).toEqual([
      { id: 'a' },
    ]);
    expect(queryClient.getQueryData(orgQueryKeys.members('org_b'))).toEqual([
      { id: 'b' },
    ]);
  });

  it('never sends a switch superseded while it waited for a refresh', async () => {
    let finishRefresh: () => void = () => undefined;
    settleRefreshMock.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishRefresh = resolve;
      }),
    );
    postMock.mockResolvedValue({
      data: {
        access_token: 'latest_tok',
        active_organization: {
          ...PERSONAL_WIRE,
          id: TEAM_ID,
          type: 'TEAM',
          slug: 'acme',
        },
        my_permissions: [],
        global_role: null,
      },
    });

    const superseded = switchToPersonal();
    const latest = switchToOrganization(TEAM_ID);
    finishRefresh();

    expect(await superseded).toBeUndefined();
    await latest;
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/switch-to-organization'),
      { organization_id: TEAM_ID },
    );
  });

  describe('two callers at once for the same organization', () => {
    const TEAM_SWITCH = {
      data: {
        access_token: 'team_tok',
        active_organization: {
          ...PERSONAL_WIRE,
          id: TEAM_ID,
          type: 'TEAM',
          slug: 'acme',
        },
        my_permissions: ['membership:update'],
        global_role: null,
      },
    };

    /** A switch POST that answers only when told to. */
    function openPost() {
      let answer: (value: unknown) => void = (_value) => undefined;
      let refuse: (error: unknown) => void = (_error) => undefined;
      postMock.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      return {
        answer: (value: unknown) => answer(value),
        refuse: (error: unknown) => refuse(error),
      };
    }

    it('sends one switch and gives both its answer', async () => {
      const post = openPost();
      const first = switchToOrganization(TEAM_ID);
      const second = switchToOrganization(TEAM_ID);
      await vi.waitFor(() => expect(postMock).toHaveBeenCalled());
      post.answer(TEAM_SWITCH);

      expect((await first)?.activeOrganization?.id).toBe(TEAM_ID);
      expect((await second)?.activeOrganization?.id).toBe(TEAM_ID);
      expect(postMock).toHaveBeenCalledTimes(1);
      expect(captureMock).toHaveBeenCalledTimes(1);
    });

    it('refuses both when the switch is refused, and a later one starts afresh', async () => {
      const post = openPost();
      const first = switchToOrganization(TEAM_ID);
      const second = switchToOrganization(TEAM_ID);
      const refused = Promise.allSettled([first, second]);
      await vi.waitFor(() => expect(postMock).toHaveBeenCalled());
      post.refuse(new Error('refused'));

      expect((await refused).map((outcome) => outcome.status)).toEqual([
        'rejected',
        'rejected',
      ]);
      postMock.mockResolvedValueOnce(TEAM_SWITCH);
      expect((await switchToOrganization(TEAM_ID))?.activeOrganization?.id).toBe(TEAM_ID);
      expect(postMock).toHaveBeenCalledTimes(2);
    });

    it('does not join a switch another one has superseded', async () => {
      postMock.mockResolvedValue(TEAM_SWITCH);
      const superseded = switchToOrganization(TEAM_ID);
      const other = switchToPersonal();
      const latest = switchToOrganization(TEAM_ID);

      expect(await superseded).toBeUndefined();
      expect(await other).toBeUndefined();
      expect((await latest)?.activeOrganization?.id).toBe(TEAM_ID);
    });
  });

  /*
   * E-1: a read of the workspace being left that is still out when the switch lands — or one
   * retried after it — would go out with the new token and be cached under the old key.
   */
  describe('what the workspace being left still has out (E-1)', () => {
    const PERSONAL_SWITCH = {
      data: {
        access_token: 'personal_tok',
        active_organization: PERSONAL_WIRE,
        my_permissions: [],
        global_role: null,
      },
    };

    beforeEach(() => {
      useOrganizationStore
        .getState()
        .setActiveOrganization(BASE_CTX.activeOrganization, []);
    });

    it('cancels them when the switch starts — their answer is never cached', async () => {
      const answerRead = startTeamRead();
      postMock.mockResolvedValue(PERSONAL_SWITCH);

      const switching = switchToPersonal();
      answerRead(['answered for the team']);
      await switching;

      expect(queryClient.getQueryData(TEAM_PATIENTS)).toBeUndefined();
    });

    it('cancels what was started while the POST was out, before the token flips', async () => {
      let answerSwitch: (value: unknown) => void = (_value) => undefined;
      postMock.mockReturnValue(
        new Promise((resolve) => {
          answerSwitch = resolve;
        }),
      );
      let fetchingAtFlip: string | undefined;
      setAccessTokenMock.mockImplementation(() => {
        fetchingAtFlip = queryClient.getQueryState(TEAM_PATIENTS)?.fetchStatus;
      });

      const switching = switchToPersonal();
      await vi.waitFor(() => expect(postMock).toHaveBeenCalled());
      const answerRead = startTeamRead();
      answerSwitch(PERSONAL_SWITCH);
      await switching;
      answerRead(['answered with the new token']);
      await Promise.resolve();

      expect(fetchingAtFlip).toBe('idle');
      expect(queryClient.getQueryData(TEAM_PATIENTS)).toBeUndefined();
    });

    it('drops a me/context read answered after the switch: it names the workspace left', async () => {
      const late = Promise.withResolvers<MeContext>();
      postMock.mockResolvedValue(PERSONAL_SWITCH);
      queryClient.setQueryData(meContextQueryKey, BASE_CTX);
      const reading = queryClient
        .fetchQuery({ queryKey: meContextQueryKey, queryFn: () => late.promise })
        .catch(() => undefined);
      await switchToPersonal();
      late.resolve(BASE_CTX);
      await reading;
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(
        queryClient.getQueryData<MeContext>(meContextQueryKey)?.activeOrganization?.id,
      ).toBe(PERSONAL_ID);
    });

    it('lets a message still being sent go out before it asks for the new token', async () => {
      postMock.mockReset().mockResolvedValue(PERSONAL_SWITCH);
      const reply = Promise.withResolvers<void>();
      guardUnsentWork(reply.promise);
      const switching = switchToPersonal();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(postMock).not.toHaveBeenCalled();
      reply.resolve();
      await switching;
      expect(postMock).toHaveBeenCalledOnce();
    });

    it('sends a removal still behind its Undo first, and waits for its answer', async () => {
      postMock.mockReset().mockResolvedValue(PERSONAL_SWITCH);
      const answer = Promise.withResolvers<void>();
      const sendHeld = vi.fn(() => answer.promise);
      unsentWork.sendHeld = sendHeld;
      const switching = switchToPersonal();
      // At once, under the token of the workspace being left.
      expect(sendHeld).toHaveBeenCalledTimes(1);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(postMock).not.toHaveBeenCalled();
      answer.resolve();
      await switching;
      expect(postMock).toHaveBeenCalledOnce();
    });

    it('waits ten seconds at most for a removal that gets no answer', async () => {
      vi.useFakeTimers();
      try {
        postMock.mockReset().mockResolvedValue(PERSONAL_SWITCH);
        unsentWork.sendHeld = () => new Promise(() => undefined);
        const switching = switchToPersonal();
        await vi.advanceTimersByTimeAsync(9_999);
        expect(postMock).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(postMock).toHaveBeenCalledOnce();
        await switching;
      } finally {
        vi.useRealTimers();
      }
    });

    it('leaves the reads of the organization being entered alone', async () => {
      const answerRead = startTeamRead();
      postMock.mockResolvedValue({
        data: {
          access_token: 'team_tok',
          active_organization: {
            ...PERSONAL_WIRE,
            id: TEAM_ID,
            type: 'TEAM',
            slug: 'acme',
          },
          my_permissions: [],
          global_role: null,
        },
      });

      await switchToOrganization(TEAM_ID);
      answerRead(['still the team']);

      await vi.waitFor(() =>
        expect(queryClient.getQueryData(TEAM_PATIENTS)).toEqual(['still the team']),
      );
    });

    it('reports the organization a switch is moving to until it lands', async () => {
      let answerSwitch: (value: unknown) => void = (_value) => undefined;
      postMock.mockReturnValue(
        new Promise((resolve) => {
          answerSwitch = resolve;
        }),
      );

      const switching = switchToPersonal();
      expect(switchInFlightTo()).toBe(PERSONAL_ID);
      answerSwitch(PERSONAL_SWITCH);
      await switching;

      expect(switchInFlightTo()).toBeNull();
    });
  });

  it('puts no token back when the session ended while the switch was out', async () => {
    getAccessTokenMock.mockReturnValueOnce('tok').mockReturnValue(null);
    postMock.mockResolvedValue({
      data: {
        access_token: 'late_tok',
        active_organization: PERSONAL_WIRE,
        my_permissions: [],
        global_role: null,
      },
    });
    expect(await switchToPersonal()).toBeUndefined();
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(setAccessTokenMock).not.toHaveBeenCalled();
    expect(captureMock).not.toHaveBeenCalled();
  });

  it('drops a superseded switch so the latest org wins the token (race guard)', async () => {
    const ORG_A = 'org_aaaaaaaaaaaaaaaaaaaaa';
    const ORG_B = 'org_bbbbbbbbbbbbbbbbbbbbb';
    const wireFor = (id: string) => ({
      id,
      name: 'Acme',
      slug: 'acme',
      type: 'TEAM' as const,
      status: 'ACTIVE' as const,
      logo_url: null,
      created_at: TS,
      updated_at: TS,
    });

    let resolveA!: (v: unknown) => void;
    let resolveB!: (v: unknown) => void;
    const pendingA = new Promise((r) => {
      resolveA = r;
    });
    const pendingB = new Promise((r) => {
      resolveB = r;
    });
    postMock.mockReturnValueOnce(pendingA).mockReturnValueOnce(pendingB);

    // Two switches, A first (older) and already sent, then B (latest).
    const switchA = switchToOrganization(ORG_A);
    await vi.waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    const switchB = switchToOrganization(ORG_B);

    // The latest switch (B) resolves first and applies its token + context.
    resolveB({
      data: {
        access_token: 'tok_b',
        active_organization: wireFor(ORG_B),
        my_permissions: [],
        global_role: null,
      },
    });
    await switchB;

    // The superseded switch (A) resolves LATE — it must be discarded, never
    // clobber the token back to the previous tenant.
    resolveA({
      data: {
        access_token: 'tok_a',
        active_organization: wireFor(ORG_A),
        my_permissions: [],
        global_role: null,
      },
    });
    const staleResult = await switchA;

    expect(staleResult).toBeUndefined();
    expect(setAccessTokenMock).toHaveBeenCalledWith('tok_b');
    expect(setAccessTokenMock).not.toHaveBeenCalledWith('tok_a');
    expect(setAccessTokenMock).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryData<MeContext>(meContextQueryKey)?.activeOrganization?.id,
    ).toBe(ORG_B);
  });
});

/*
 * Leaving the clinic the token carries left its `org` claim on the token, so the next guard read
 * me/context on it and landed on a 404. The refresh moves the session to the next clinic.
 */
describe('renewSessionAfterLeaving', () => {
  const original = window.location;
  const assign = vi.fn();
  /** What me/context answers with the renewed token: the personal workspace is next. */
  const NEXT_CTX: MeContext = {
    ...BASE_CTX,
    activeOrganization: { ...BASE_ORGS[1] } as OrganizationSummary,
    myPermissions: [],
  };
  const PERSONAL_PATIENTS = ['app', 'patients', PERSONAL_ID, 'list'] as const;

  beforeEach(() => {
    refreshMock.mockReset();
    refreshMock.mockResolvedValue(undefined);
    hydrateMock.mockReset();
    hydrateMock.mockImplementation(async () => {
      queryClient.setQueryData(meContextQueryKey, NEXT_CTX);
      deriveOrgContext(NEXT_CTX);
      return NEXT_CTX;
    });
    assign.mockReset();
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...original, assign },
    });
    useOrganizationStore
      .getState()
      .setActiveOrganization(BASE_CTX.activeOrganization, []);
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: original,
    });
  });

  it('drops the context, settles a refresh in flight, renews, then reads the context again', async () => {
    const steps: string[] = [];
    const context = () =>
      queryClient.getQueryData(meContextQueryKey) ? 'context' : 'none';
    settleRefreshMock.mockImplementation(async () => {
      steps.push(`settle with ${context()}`);
    });
    refreshMock.mockImplementation(async () => {
      steps.push(`refresh with ${context()}`);
    });
    const hydrate = hydrateMock.getMockImplementation();
    hydrateMock.mockImplementation(async () => {
      steps.push('read the context');
      return hydrate?.();
    });

    await renewSessionAfterLeaving();

    // The refresh switches back to whatever the cached context names — the workspace left.
    expect(steps).toEqual(['settle with none', 'refresh with none', 'read the context']);
    expect(assign).not.toHaveBeenCalled();
  });

  it('cancels the left workspace’s reads before the refresh — their answer is never cached', async () => {
    const answerRead = startTeamRead();
    let fetchingAtRefresh: string | undefined;
    refreshMock.mockImplementation(async () => {
      fetchingAtRefresh = queryClient.getQueryState(TEAM_PATIENTS)?.fetchStatus;
    });

    await renewSessionAfterLeaving();
    answerRead(['answered for the team left']);
    await Promise.resolve();

    expect(fetchingAtRefresh).toBe('idle');
    expect(queryClient.getQueryData(TEAM_PATIENTS)).toBeUndefined();
  });

  it('cancels again once the token has moved — before the context is read', async () => {
    refreshMock.mockImplementation(async () => {
      startTeamRead();
    });
    let fetchingAtContextRead: string | undefined;
    hydrateMock.mockImplementation(async () => {
      fetchingAtContextRead = queryClient.getQueryState(TEAM_PATIENTS)?.fetchStatus;
      deriveOrgContext(NEXT_CTX);
      return NEXT_CTX;
    });

    await renewSessionAfterLeaving();

    expect(fetchingAtContextRead).toBe('idle');
  });

  // The store kept naming the team left until the next guard hydrated, so a live poll or a
  // refetch on focus went out with the next team's token and was cached under the left key.
  it('moves the store onto the next workspace and drops what is cached under the left one', async () => {
    queryClient.setQueryData(TEAM_PATIENTS, ['read while still a member']);
    queryClient.setQueryData(PERSONAL_PATIENTS, ['the next workspace']);
    let answerRead: (rows: string[]) => void = (_rows) => undefined;
    const hydrate = hydrateMock.getMockImplementation();
    hydrateMock.mockImplementation(async () => {
      // A poll keyed to the team left fires while me/context is out — with the new token.
      answerRead = startTeamRead();
      return hydrate?.();
    });

    await renewSessionAfterLeaving();
    answerRead(['the next workspace, under the left one’s key']);
    await Promise.resolve();

    expect(useOrganizationStore.getState().organizationId).toBe(PERSONAL_ID);
    expect(queryClient.getQueryData(meContextQueryKey)).toEqual(NEXT_CTX);
    expect(queryClient.getQueryData(TEAM_PATIENTS)).toBeUndefined();
    expect(queryClient.getQueryData(PERSONAL_PATIENTS)).toEqual(['the next workspace']);
  });

  it('says that the session moved on here', async () => {
    await expect(renewSessionAfterLeaving(TEAM_ID)).resolves.toBe(true);
  });

  it('leaves a person alone who is in another clinic by the time the leave lands', async () => {
    useOrganizationStore
      .getState()
      .setActiveOrganization(NEXT_CTX.activeOrganization, []);
    await expect(renewSessionAfterLeaving(TEAM_ID)).resolves.toBe(false);
    expect(refreshMock).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(meContextQueryKey)).toBeDefined();
  });

  it('gives way to a switch started while it refreshes — also when that refresh fails', async () => {
    const answer = Promise.withResolvers<never>();
    postMock.mockReset().mockReturnValue(answer.promise);
    let switching: Promise<unknown> = Promise.resolve();
    refreshMock.mockImplementation(async () => {
      switching = switchToOrganization('org_elsewhere').catch(() => undefined);
      throw new Error('refresh unanswered');
    });
    await expect(renewSessionAfterLeaving(TEAM_ID)).resolves.toBe(false);
    answer.reject(new Error('the switch itself is not the point'));
    await switching;
    expect(hydrateMock).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it.each([
    ['the refresh', () => refreshMock.mockRejectedValue(new Error('refresh unanswered'))],
    [
      'the context read',
      () => hydrateMock.mockRejectedValue(new Error('me/context failed')),
    ],
  ])(
    'hands the tab to a full load of / when %s fails, and never settles',
    async (_step, fail) => {
      fail();
      const settled = vi.fn();

      void renewSessionAfterLeaving().then(settled, settled);

      await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();
    },
  );
});
