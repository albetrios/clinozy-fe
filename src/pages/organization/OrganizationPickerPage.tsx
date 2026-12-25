import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { organizationHome } from '@/lib/routes/index.ts';
import { cn } from '@/lib/utils.ts';
import { toneForLabel } from '@/shared/app/app-tone-label.ts';
import { TONE_CLASSES } from '@/shared/app/app-tones.ts';
import { AUTH_KEYS, AUTH_NS } from '@/shared/auth/auth-shell.constants.ts';
import { TonePill } from '@/shared/components/Cells/TonePill/index.ts';
import { CreateOrganizationDialog } from '@/shared/components/CreateOrganizationDialog/index.ts';
import { EmptyState } from '@/shared/components/EmptyState/index.ts';
import {
  PublicCard,
  PublicCardHeader,
  PublicFrame,
} from '@/shared/components/PublicFrame/index.ts';
import { RateLimitNotice } from '@/shared/components/RateLimitNotice/index.ts';
import { SkeletonBar } from '@/shared/components/SkeletonRows/index.ts';
import { ThemeModeToggle } from '@/shared/components/ThemeModeToggle/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { SectionErrorBoundary } from '@/shared/components/WidgetErrorBoundary/index.ts';
import {
  getRateLimitRetryAfterSeconds,
  isRateLimitError,
} from '@/shared/errors/rate-limit.ts';
import { useSignInClinic } from '@/shared/hooks/useSignInClinic/index.ts';
import { Building, ChevronRight, Plus, Star } from '@/shared/icons/index.ts';
import { LAYOUT_KEYS, LAYOUT_NS } from '@/shared/layouts/layout.constants.ts';
import { toOrganizationStatus } from '@/shared/store/useOrganizationStore/index.ts';
import { useMyInvitations } from '@/shared/tenancy/my-invitations.ts';
import {
  type MyOrganizationSummary,
  useMyOrganizationSummaries,
} from '@/shared/tenancy/my-organization-summaries.ts';

import { InvitationList } from './components/InvitationList/index.ts';

/** The picker's say in which clinic opens at sign-in (feat-choose-default-clinic). */
interface DefaultChoice {
  /** The pinned clinic, or `null` for the clinic used last. */
  readonly pinnedId: string | null;
  /** Pin a clinic, or `null` to go back to the clinic used last. */
  readonly choose: (organizationId: string | null) => void;
}

/**
 * One organization as an All sections row (`shell.md:43`; H:532): the 28px
 * tile in the name's hashed tone with the 16px icon, the name 13px/600 over
 * the slug 11.5px, a chevron at the end. The active organization is the
 * current row — `canvas` with the `border-strong` edge — and hover is `muted`.
 *
 * With two or more clinics a star sits before the chevron: it makes the clinic the one that
 * opens at sign-in, or — on the default clinic, which also reads "Default" — goes back to the
 * clinic used last. The link's `after:` layer makes the whole row open the clinic; only the
 * star sits above it. A long name wraps rather than being cut. A clinic clinozy-be has
 * suspended reads "Suspended", so opening it is no surprise.
 */
function OrganizationRow({
  organization,
  defaultChoice,
}: {
  organization: MyOrganizationSummary & { slug: string };
  defaultChoice: DefaultChoice | null;
}) {
  const { t } = useTranslation(AUTH_NS);
  const { t: tLayout } = useTranslation(LAYOUT_NS);
  const isDefault = defaultChoice?.pinnedId === organization.id;
  // The picker's own copy lives in `auth`, which this page loads — not in `layout`, whose
  // English strings ship in the first-paint chunk.
  const starLabel = t(
    isDefault
      ? AUTH_KEYS.organizationPicker.removeDefault
      : AUTH_KEYS.organizationPicker.makeDefault,
    { name: organization.name },
  );
  return (
    <div
      className={cn(
        'relative flex min-w-0 items-center gap-1.5 rounded-lg border py-1.5 ps-1.5 pe-2 transition-colors',
        organization.isActive
          ? 'bg-canvas border-border-strong'
          : 'hover:bg-muted border-transparent',
      )}
    >
      <Link
        {...organizationHome(organization.slug)}
        aria-current={organization.isActive ? 'true' : undefined}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-start after:absolute after:inset-0 after:rounded-lg"
        data-testid={`organization-picker-option-${organization.slug}`}
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex size-7 flex-none items-center justify-center rounded-md',
            TONE_CLASSES[toneForLabel(organization.name)].surface,
          )}
        >
          <Building className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir="auto" className="text-body leading-[1.3] font-semibold break-words">
            {organization.name}
          </span>
          <span
            dir="ltr"
            className="text-muted-foreground text-caption truncate [text-align:match-parent] leading-[1.3]"
          >
            {organization.slug}
          </span>
        </span>
        {toOrganizationStatus(organization.status) === 'suspended' ? (
          <TonePill
            tone="neutral"
            size="sm"
            className="shrink-0"
            data-testid={`organization-picker-suspended-badge-${organization.slug}`}
          >
            {tLayout(LAYOUT_KEYS.app.orgSwitcher.suspendedBadge)}
          </TonePill>
        ) : null}
        {isDefault ? (
          <TonePill
            tone="neutral"
            size="sm"
            className="shrink-0"
            data-testid={`organization-picker-default-badge-${organization.slug}`}
          >
            {tLayout(LAYOUT_KEYS.app.orgSwitcher.defaultBadge)}
          </TonePill>
        ) : null}
      </Link>
      {defaultChoice ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={isDefault}
          aria-label={starLabel}
          title={starLabel}
          onClick={() => defaultChoice.choose(isDefault ? null : organization.id)}
          className={cn(
            'relative z-10 shrink-0',
            isDefault ? 'text-primary' : 'text-muted-foreground',
          )}
          data-testid={`organization-picker-default-${organization.slug}`}
        >
          <Star
            className={cn('size-4', isDefault && 'fill-current')}
            aria-hidden="true"
          />
        </Button>
      ) : null}
      <ChevronRight
        className="text-muted-foreground size-4 shrink-0 rtl:rotate-180"
        aria-hidden="true"
      />
    </div>
  );
}

/** How long a 429 without a retry delay waits before the list loads again. */
const RATE_LIMIT_WAIT_SECONDS = 5;

/**
 * The list could not be read: the design's dashed card with the retry as its action — or, for a
 * 429, the "too many requests" notice, which loads the list again by itself once the server's
 * wait is over.
 */
function OrganizationListError({
  error,
  refetch,
}: {
  error: unknown;
  refetch: () => Promise<unknown>;
}) {
  const { t } = useTranslation(AUTH_NS);
  useEffect(() => {
    if (!isRateLimitError(error)) return;
    const waitSeconds = getRateLimitRetryAfterSeconds(error) ?? RATE_LIMIT_WAIT_SECONDS;
    const id = window.setTimeout(() => void refetch(), waitSeconds * 1000);
    return () => window.clearTimeout(id);
  }, [error, refetch]);

  if (isRateLimitError(error)) return <RateLimitNotice error={error} />;
  return (
    <div data-testid="organization-picker-error">
      <EmptyState
        variant="card"
        title={t(AUTH_KEYS.organizationPicker.loadError)}
        action={
          /*
            No `disabled`/spinner here on purpose. Retrying resets the query to
            pending, so this whole card unmounts and the skeletons take its
            place — the feedback PICK-1 asked for, and a button that is gone
            cannot be spammed. A disabled state would never be rendered.
          */
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            data-testid="organization-picker-retry"
          >
            {t(AUTH_KEYS.common.tryAgain)}
          </Button>
        }
      />
    </div>
  );
}

/**
 * The organization list. Split out so the boundary below wraps a real unit: a
 * throw in a row (a malformed slug, a missing field) takes the list, not the
 * page — and the `Create organization` action underneath stays reachable, which
 * matters because this screen is where the resolver sends a user who has
 * nowhere else to land.
 */
function OrganizationList({ invited }: { invited: boolean }) {
  const { t } = useTranslation(AUTH_NS);
  /*
   * The same list, under the same cache key, that the guard chain and the
   * switcher read. The guard that sent the user here already resolved
   * it, so the FIRST paint shows the real list instead of flashing two skeletons
   * for the length of a cached response (PICK-2). The hook raises no toast; this
   * list renders its own error card with a retry.
   */
  const { data, isLoading, isError, error, refetch } = useMyOrganizationSummaries();
  // A personal organization has no slug, so it has no row to link to.
  const organizations = (data ?? []).filter(
    (org): org is MyOrganizationSummary & { slug: string } => org.slug !== null,
  );

  // Someone who is only invited has their invitations above, not "you're not part of any yet".
  const isEmpty = !(isLoading || isError || invited) && organizations.length === 0;
  // The clinic that opens at sign-in — only with two or more clinics to choose between.
  const { pinnedId, canChoose, choose } = useSignInClinic();
  const defaultChoice: DefaultChoice | null = canChoose ? { pinnedId, choose } : null;

  return (
    <>
      {isLoading && (
        <>
          <SkeletonBar shape="field" className="h-11" />
          <SkeletonBar shape="field" className="h-11" />
        </>
      )}

      {isError && <OrganizationListError error={error} refetch={refetch} />}

      {isEmpty && (
        <EmptyState
          variant="inline"
          testId="organization-picker-empty"
          title={t(AUTH_KEYS.organizationPicker.empty)}
          className="px-1.5 py-2"
        />
      )}

      {!(isLoading || isError) &&
        organizations.map((organization) => (
          <OrganizationRow
            key={organization.id}
            organization={organization}
            defaultChoice={defaultChoice}
          />
        ))}

      {defaultChoice && !(isLoading || isError) ? (
        <p
          className="text-muted-foreground text-caption px-1.5 pt-1"
          data-testid="organization-picker-default-hint"
        >
          {t(AUTH_KEYS.organizationPicker.defaultHint)}
        </p>
      ) : null}
    </>
  );
}

/**
 * Organization picker — choose which organization to enter. Selecting one
 * navigates to its home (the member's role home); the organization guard syncs
 * context from the URL and persists the choice for the `/` resolver. The
 * signed-out canvas and its 360px card: the heading, the pending invitations
 * (D84 — Accept or Decline each), the list as All sections rows, then "Create
 * organization". Someone invited into no organization yet reads "You're
 * invited", and the create action becomes "Create my own organization instead".
 */
export function OrganizationPickerPage() {
  const { t } = useTranslation(AUTH_NS);
  const [createOpen, setCreateOpen] = useState(false);
  const invitations = useMyInvitations().data ?? [];
  const organizations = useMyOrganizationSummaries().data;
  const invited = invitations.length > 0;
  // Invited and in no organization yet: this screen is their invitations (D84), with
  // "create my own" as the way out instead of the main path.
  const onlyInvited =
    invited &&
    organizations !== undefined &&
    !organizations.some((org) => org.slug !== null);

  return (
    <PublicFrame
      testId="organization-page"
      mainId="organization-main"
      controls={<ThemeModeToggle surface="frame" />}
    >
      <PublicCard>
        <PublicCardHeader
          title={t(
            onlyInvited
              ? AUTH_KEYS.organizationPicker.invitedHeading
              : AUTH_KEYS.organizationPicker.heading,
          )}
          description={t(
            onlyInvited
              ? AUTH_KEYS.organizationPicker.invitedSubheading
              : AUTH_KEYS.organizationPicker.subheading,
          )}
        />

        {invited ? (
          <div className="-mx-1.5">
            <SectionErrorBoundary
              title={t(AUTH_KEYS.organizationPicker.invitationsTitle)}
              testId="organization-picker-invitations-error"
            >
              <InvitationList invitations={invitations} />
            </SectionErrorBoundary>
          </div>
        ) : null}

        <div className="-mx-1.5 flex flex-col gap-0.5">
          <SectionErrorBoundary
            title={t(AUTH_KEYS.organizationPicker.listTitle)}
            testId="organization-picker-list-error"
          >
            <OrganizationList invited={invited} />
          </SectionErrorBoundary>
        </div>

        <Button
          variant="outline"
          className="w-full"
          onClick={() => setCreateOpen(true)}
          data-testid="organization-picker-create"
        >
          <Plus className="size-4" />
          {t(
            onlyInvited
              ? AUTH_KEYS.organizationPicker.createOwn
              : AUTH_KEYS.organizationPicker.create,
          )}
        </Button>
      </PublicCard>

      <CreateOrganizationDialog open={createOpen} onOpenChange={setCreateOpen} />
    </PublicFrame>
  );
}
