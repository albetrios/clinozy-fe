import { Controller, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { type Weekday, WEEKDAY_VALUES } from '@/shared/api/app/app-schema.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { isInvitationExpired } from '@/shared/api/organization-contracts.ts';
import {
  DrawerChips,
  DrawerField,
  DrawerFieldGrid,
  DrawerInfo,
  DrawerInput,
  DrawerPhoneInput,
  DrawerStepBody,
  DrawerStepper,
  DrawerSwatches,
  DrawerToggle,
  useDrawerFieldIds,
} from '@/shared/components/DrawerField/index.ts';
import { nextTimeSlot, TimePicker } from '@/shared/components/Picker/TimePicker/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import type { HoursFormat } from '@/shared/hooks/useHoursFormat/index.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';

import { USERS_KEYS, USERS_NS } from '../../users.constants.ts';
import type { TeamPill } from '../TeamCells/index.ts';
import {
  COMMISSION_QUICK,
  USER_FORM_LIMITS,
  USER_TONES,
  type UserFormValues,
} from './user-form.ts';

const K = USERS_KEYS.drawer;

/** An invitation's Email line, by whether the viewer may delete it. */
const INVITED_EMAIL_HINTS = {
  delete: K.hints.emailInvited,
  ask: K.hints.emailInvitedAsk,
} as const;

/** What both steps' fields read. */
interface UserFieldsProps {
  form: UseFormReturn<UserFormValues>;
  /** The form's values as they stand (`useWatch`). */
  values: UserFormValues;
  /** Unique per drawer: the controls' DOM ids derive from it. */
  idPrefix: string;
  /** The drawer's root test id: the controls' derive from it (`user-drawer-name`). */
  testId: string;
  readOnly: boolean;
}

/**
 * Step 1, "Profile, roles & branches" (`users.md:105–112`; research-users §3): Profile — Name
 * (an edit only, read-only: it follows the person's own profile; a new user names themselves),
 * Mobile, Email* (read-only once invited: clinozy-be's edit takes no email; an
 * invitation's says to delete it and invite again), Colour; Roles &
 * branches — Roles* (pick order: the first is the main role; 1–10; the owner's are fixed; a role
 * beyond the viewer's own access is dimmed and named under the chips — a picked one stays
 * enabled until taken off), Gets
 * access to (read-only), Branches (only with two or more open).
 */
export function UserProfileFields({
  form,
  values,
  idPrefix,
  testId,
  readOnly,
  showName,
  emailLocked,
  invitedEmail,
  canGiveRole,
  rolesLocked,
  initials,
  roleOptions,
  access,
  branches,
  multiBranch,
}: UserFieldsProps & {
  /** An edit: the person's name, read-only. */
  showName: boolean;
  /** The email is the sign-in id of an invited or joined member. */
  emailLocked: boolean;
  /**
   * An invitation's locked Email says what to do with a wrong address: `delete` — delete it and
   * invite again (the viewer may); `ask` — ask someone who can remove people; null — not an
   * invitation.
   */
  invitedEmail: 'delete' | 'ask' | null;
  /**
   * Whether the viewer may give a role (they hold every code it grants). A role they may not is
   * dimmed and named under the chips — clinozy-be would refuse the save.
   */
  canGiveRole: (roleId: string) => boolean;
  /** The owner's roles — clinozy-be refuses a change (transfer ownership first). */
  rolesLocked: boolean;
  /** The person's initials, on the picked swatch ("✓" before a name). */
  initials: string;
  /** Every role on offer, in its tone. */
  roleOptions: readonly TeamPill[];
  /** "Gets access to". */
  access: string;
  branches: readonly BranchOption[];
  multiBranch: boolean;
}) {
  const { t } = useTranslation(USERS_NS);
  const field = useDrawerFieldIds(form, idPrefix);
  const name = field('name');
  const mobile = field('phone');
  const email = field('email');
  const roles = field('roleIds');
  // A branch closed for a while is no chip: the chips' picks keep it, so the person stays on it.
  const notOpen = (ids: readonly string[]) =>
    ids.filter((id) => !branches.some((branch) => branch.id === id));
  const beyond = rolesLocked ? [] : roleOptions.filter((role) => !canGiveRole(role.id));
  const beyondHint = t(USERS_KEYS.roles.locked.notYours);
  const beyondChip = (picked: boolean) =>
    picked ? { hint: beyondHint } : { disabled: true, hint: beyondHint };
  const invitedEmailId = `${email.id}-invited`;
  const emailDescribedBy =
    [email.control['aria-describedby'], invitedEmail ? invitedEmailId : undefined]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <DrawerStepBody readOnly={readOnly}>
      <DrawerFieldGrid title={t(K.groups.profile)}>
        {showName ? (
          <DrawerField
            span="half"
            label={t(K.fields.name)}
            htmlFor={name.id}
            hint={t(K.hints.name)}
          >
            <DrawerInput
              {...name.control}
              {...form.register('name')}
              readOnly
              autoComplete="off"
              data-testid={`${testId}-name`}
            />
          </DrawerField>
        ) : null}
        <DrawerField
          span="half"
          label={t(K.fields.mobile)}
          htmlFor={mobile.id}
          hint={t(K.hints.mobile)}
          error={mobile.error}
        >
          <Controller
            control={form.control}
            name="phone"
            render={({ field: control }) => (
              <DrawerPhoneInput
                {...mobile.control}
                value={control.value}
                onChange={control.onChange}
                onBlur={control.onBlur}
                data-testid={`${testId}-mobile`}
              />
            )}
          />
        </DrawerField>
        <DrawerField
          span="half"
          label={t(K.fields.email)}
          htmlFor={email.id}
          required
          error={email.error}
        >
          <DrawerInput
            {...email.control}
            aria-describedby={emailDescribedBy}
            {...form.register('email')}
            type="email"
            aria-required="true"
            readOnly={emailLocked}
            maxLength={USER_FORM_LIMITS.email}
            placeholder={t(K.placeholders.email)}
            autoComplete="off"
            data-testid={`${testId}-email`}
          />
          {invitedEmail ? (
            // Under the input, wrapping — the label row's hint truncates a line this long.
            <p
              id={invitedEmailId}
              data-testid={`${testId}-email-invited`}
              className="text-detail text-muted-foreground"
            >
              {t(INVITED_EMAIL_HINTS[invitedEmail])}
            </p>
          ) : null}
        </DrawerField>
        <DrawerField label={t(K.fields.colour)} hint={t(K.hints.colour)}>
          <DrawerSwatches
            label={t(K.fields.colour)}
            tones={USER_TONES}
            value={values.tone}
            onChange={(tone) => form.setValue('tone', tone, { shouldDirty: true })}
            mark={initials}
            testId={`${testId}-colour`}
          />
        </DrawerField>
      </DrawerFieldGrid>

      <DrawerFieldGrid title={t(K.groups.rolesBranches)}>
        <DrawerField
          label={t(K.fields.roles)}
          hint={t(K.hints.roles)}
          required
          error={roles.error}
        >
          <DrawerChips<string>
            multiple
            ordered
            label={t(K.fields.roles)}
            options={roleOptions.map((role) => ({
              value: role.id,
              label: role.label,
              tone: role.tone,
              // Beyond the viewer's own access: dimmed, not pickable — the save would be refused.
              // A picked one (held, or a starting pick) stays enabled so it can be taken off;
              // once off it is dimmed like the rest.
              ...(canGiveRole(role.id)
                ? {}
                : beyondChip(values.roleIds.includes(role.id))),
            }))}
            value={values.roleIds}
            disabled={rolesLocked}
            describedBy={beyond.length > 0 ? `${idPrefix}-roles-beyond` : undefined}
            onChange={(roleIds) => {
              // clinozy-be takes at most ten roles: an eleventh pick is not taken.
              if (roleIds.length > USER_FORM_LIMITS.roles) return;
              form.setValue('roleIds', roleIds, { shouldDirty: true });
              form.clearErrors('roleIds');
            }}
            testId={`${testId}-roles`}
          />
          {beyond.length > 0 ? (
            <p
              id={`${idPrefix}-roles-beyond`}
              data-testid={`${testId}-roles-beyond`}
              className="text-detail text-muted-foreground mt-1.5"
            >
              {t(K.hints.rolesBeyond, {
                roles: beyond.map((role) => role.label).join(', '),
              })}
            </p>
          ) : null}
        </DrawerField>
        <DrawerField label={t(K.fields.access)}>
          <DrawerInfo testId={`${testId}-access`}>{access}</DrawerInfo>
        </DrawerField>
        {multiBranch ? (
          <DrawerField label={t(K.fields.branches)} hint={t(K.hints.branches)}>
            <DrawerChips
              multiple
              label={t(K.fields.branches)}
              options={branches.map((branch) => ({
                value: branch.id,
                label: branch.name,
                tone: branch.tone,
              }))}
              value={values.branchIds}
              onChange={(ids) =>
                form.setValue('branchIds', [...ids, ...notOpen(values.branchIds)], {
                  shouldDirty: true,
                })
              }
              testId={`${testId}-branches`}
            />
          </DrawerField>
        ) : null}
      </DrawerFieldGrid>
    </DrawerStepBody>
  );
}

/**
 * The invited member's Status (`users.md:117`; D17): "Invitation expires 10
 * Oct" / "Invitation expired" read-only, and "Resend invitation" — an expired
 * link too: clinozy-be sends a fresh one (T11).
 */
function InvitationStatus({
  invitation,
  canResend,
  resending,
  onResend,
  testId,
}: {
  invitation: { id: string; expiresAt: string };
  canResend: boolean;
  resending: boolean;
  onResend: () => void;
  testId: string;
}) {
  const { t } = useTranslation(USERS_NS);
  const { formatDate } = useLocaleFormat();
  const expired = isInvitationExpired(invitation);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span
        data-testid={`${testId}-invitation`}
        className={
          expired ? 'text-detail text-destructive' : 'text-detail text-muted-foreground'
        }
      >
        {expired
          ? t(USERS_KEYS.status.expired)
          : t(USERS_KEYS.status.expires, {
              date: formatDate(invitation.expiresAt, { day: 'numeric', month: 'short' }),
            })}
      </span>
      {canResend ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={resending}
          onClick={onResend}
          data-testid={`${testId}-resend`}
          className="h-7 rounded-lg px-2.5 text-xs"
        >
          {t(K.resend)}
        </Button>
      ) : null}
    </span>
  );
}

/**
 * Step 2, "Working hours & pay" (`users.md:113–117`): Working hours — Days
 * (Mon–Sun; Appointments only offer these days), From and To (06:00–23:30
 * every 30 minutes; To lists only times after From, §7.3); Pay — Commission
 * (a stepper "% of billed" with 0% · 5% · 10% · 15%) and Status — for an
 * invited member the invitation's expiry and "Resend invitation", for a new
 * user nothing (an invitation is "Invited" until they accept).
 */
export function UserHoursFields({
  form,
  values,
  idPrefix,
  testId,
  readOnly,
  format,
  member,
  statusLocked,
  canResend,
  resending,
  onResend,
}: UserFieldsProps & {
  format: HoursFormat;
  /** The member being edited; null for a new user (no Status: an invitation starts it). */
  member: TeamMember | null;
  /** The owner's or your own status can't be flipped here. */
  statusLocked: boolean;
  canResend: boolean;
  resending: boolean;
  onResend: () => void;
}) {
  const { t } = useTranslation(USERS_NS);
  const field = useDrawerFieldIds(form, idPrefix);
  const from = field('startsAt');
  const to = field('endsAt');
  const commission = field('commissionPct');
  const invitation = member?.status === 'invited' ? member.invitation : null;

  return (
    <DrawerStepBody readOnly={readOnly}>
      <DrawerFieldGrid title={t(K.groups.hours)}>
        <DrawerField label={t(K.fields.days)} hint={t(K.hints.days)}>
          <DrawerChips<Weekday>
            multiple
            label={t(K.fields.days)}
            options={WEEKDAY_VALUES.map((day) => ({
              value: day,
              label: format.weekday(day),
            }))}
            value={values.workingDays}
            onChange={(days) => form.setValue('workingDays', days, { shouldDirty: true })}
            testId={`${testId}-days`}
          />
        </DrawerField>
        <DrawerField
          span="half"
          label={t(K.fields.from)}
          htmlFor={from.id}
          error={from.error}
        >
          <Controller
            control={form.control}
            name="startsAt"
            render={({ field: control }) => (
              <TimePicker
                {...from.control}
                value={control.value}
                onChange={(time) => {
                  control.onChange(time);
                  // To lists only later times: a From at or past it moves To on.
                  if (form.getValues('endsAt') <= time) {
                    form.setValue('endsAt', nextTimeSlot(time), { shouldDirty: true });
                  }
                }}
                label={t(K.fields.from)}
                placeholder={t(K.placeholders.time)}
                disabled={readOnly}
                testId={`${testId}-from`}
              />
            )}
          />
        </DrawerField>
        <DrawerField span="half" label={t(K.fields.to)} htmlFor={to.id} error={to.error}>
          <Controller
            control={form.control}
            name="endsAt"
            render={({ field: control }) => (
              <TimePicker
                {...to.control}
                value={control.value}
                onChange={control.onChange}
                label={t(K.fields.to)}
                placeholder={t(K.placeholders.time)}
                from={nextTimeSlot(values.startsAt)}
                disabled={readOnly}
                testId={`${testId}-to`}
              />
            )}
          />
        </DrawerField>
      </DrawerFieldGrid>

      <DrawerFieldGrid title={t(K.groups.pay)}>
        <DrawerField
          span="third"
          label={t(K.fields.commission)}
          htmlFor={commission.id}
          error={commission.error}
        >
          <Controller
            control={form.control}
            name="commissionPct"
            render={({ field: control }) => (
              <DrawerStepper
                {...commission.control}
                value={control.value}
                onValueChange={control.onChange}
                onBlur={control.onBlur}
                max={100}
                decimals={2}
                suffix={t(K.commissionSuffix)}
                quick={COMMISSION_QUICK.map((quick) => ({
                  label: t(K.commissionQuick, { value: quick }),
                  value: quick,
                }))}
                label={t(K.fields.commission)}
                disabled={readOnly}
                testId={`${testId}-commission`}
              />
            )}
          />
        </DrawerField>
        {member ? (
          <DrawerField span="half" label={t(K.fields.status)}>
            {invitation ? (
              <InvitationStatus
                invitation={invitation}
                canResend={canResend}
                resending={resending}
                onResend={onResend}
                testId={testId}
              />
            ) : (
              <DrawerToggle
                aria-label={t(K.fields.status)}
                checked={values.active}
                onCheckedChange={(active) =>
                  form.setValue('active', active, { shouldDirty: true })
                }
                onLabel={t(K.statusOn)}
                offLabel={t(K.statusOff)}
                disabled={statusLocked}
                data-testid={`${testId}-status`}
              />
            )}
          </DrawerField>
        ) : null}
      </DrawerFieldGrid>
    </DrawerStepBody>
  );
}
