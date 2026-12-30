import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { copySensitiveText } from '@/lib/sensitive-clipboard.ts';
import {
  MFA_CODE_WRONG_REASON,
  MFA_ENROLL_EXPIRED_REASON,
  type MfaEnrollment,
} from '@/shared/api/mfa-api.ts';
import type { Passkey } from '@/shared/api/passkey-contracts.ts';
import { TonePill } from '@/shared/components/Cells/TonePill/index.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import { DrawerField } from '@/shared/components/DrawerField/index.ts';
import { EmptyState } from '@/shared/components/EmptyState/index.ts';
import { PanelSkeleton } from '@/shared/components/PanelSkeleton/index.ts';
import { QrCode } from '@/shared/components/QrCode/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import { RecoveryCodesPanel } from '@/shared/components/RecoveryCodesPanel/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { SecurityOverviewCard } from '@/shared/components/SecurityOverviewCard/index.ts';
import {
  SettingsCard,
  SettingsList,
  SettingsListRow,
  settingsRowActionClass,
  SettingsRowTile,
} from '@/shared/components/SettingsCard/index.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { SettingsSectionHeader } from '@/shared/components/SettingsModal/SettingsPanelShell.tsx';
import { SkeletonBar } from '@/shared/components/SkeletonRows/index.ts';
import { useStepUpGuard } from '@/shared/components/StepUpDialog/index.ts';
import { TotpCodeInput } from '@/shared/components/TotpCodeInput/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { SectionErrorBoundary } from '@/shared/components/WidgetErrorBoundary/index.ts';
import { mapApiError } from '@/shared/errors/errorHandler.ts';
import { apiErrorReason, isUnauthorized } from '@/shared/errors/HttpError.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import {
  useBeginMfaEnrollment,
  useConfirmMfaEnrollment,
  useDisableMfa,
  useMfaStatus,
} from '@/shared/hooks/useMfa/index.ts';
import {
  usePasskeys,
  useRegisterPasskey,
  useRemovePasskey,
} from '@/shared/hooks/usePasskeys/index.ts';
import { useUnsavedChangesGuard } from '@/shared/hooks/useUnsavedChangesGuard/index.ts';
import { Copy, Fingerprint, ShieldCheck, Trash } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

/** The QR, the secret and the code — a light form: the 560px drawer (`_patterns.md:28`). */
const MFA_SETUP_PROFILE = { fieldCount: 2 } as const;

/** The setup drawer's head for its phase: scan and verify, then the recovery codes. */
function mfaSetupCopy(recoveryShown: boolean) {
  const mfa = SETTINGS_KEYS.security.mfa;
  return recoveryShown
    ? { title: mfa.recoveryTitle, sub: mfa.recoveryDescription }
    : { title: mfa.setupTitle, sub: mfa.setupDescription };
}

/** A set-up started again after a refused code: the enrollment that code spent, and its line. */
interface MfaRestart {
  spent: MfaEnrollment | null;
  line: string;
}

/**
 * The line a refused set-up code shows under the NEXT QR code, or `undefined` for a failure that
 * is not about the code (offline, a 5xx). A bare 401 is a server that sends no reason yet.
 */
function restartLineOf(error: unknown): string | undefined {
  switch (apiErrorReason(error)) {
    case MFA_CODE_WRONG_REASON:
      return SETTINGS_KEYS.security.mfa.errors.invalidCode;
    case MFA_ENROLL_EXPIRED_REASON:
      return SETTINGS_KEYS.security.mfa.errors.setupExpired;
    default:
      return isUnauthorized(error)
        ? SETTINGS_KEYS.security.mfa.errors.invalidCode
        : undefined;
  }
}

/**
 * A restart's line, once it is true: "Scan the new QR code" shows with the new one on screen — at
 * once, or after the step-up the restart needed — never over the spent secret's.
 */
function shownRestartLine(
  restart: MfaRestart | null,
  enrollment: MfaEnrollment | null,
): string | undefined {
  return restart && enrollment !== restart.spent ? restart.line : undefined;
}

/**
 * Holds the set-up drawer while the recovery codes are on screen and not said to be saved: they are
 * shown once, so an Esc by mistake lost them for good (bug 43). The drawer's own exits go through
 * `leave`, which counts a refused one for the panel to answer; the browser's Back stays put, and
 * closing the tab asks. There is nothing to discard, so no prompt.
 */
function useRecoveryCodesHold(shown: boolean) {
  const [saved, setSaved] = useState(false);
  const [refusedExits, setRefusedExits] = useState(0);
  const held = shown && !saved;
  useUnsavedChangesGuard({ when: false, hold: held });
  // The next set of codes starts over.
  if (!shown && (saved || refusedExits > 0)) {
    setSaved(false);
    setRefusedExits(0);
  }

  function leave(exit: () => void) {
    if (held) setRefusedExits((count) => count + 1);
    else exit();
  }

  return { saved, setSaved, refusedExits, leave };
}

/** The card's one button: turn two-factor off, or start setting it up. */
function MfaAction({
  enabled,
  busy,
  onSetUp,
  onDisable,
}: {
  enabled: boolean;
  busy: boolean;
  onSetUp: () => void;
  onDisable: () => void;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  return enabled ? (
    <Button
      variant="outline"
      size="sm"
      onClick={onDisable}
      disabled={busy}
      data-testid="mfa-disable"
    >
      {t(SETTINGS_KEYS.security.mfa.disable)}
    </Button>
  ) : (
    <Button size="sm" onClick={onSetUp} disabled={busy} data-testid="mfa-setup">
      <ShieldCheck data-icon="inline-start" />
      {t(SETTINGS_KEYS.security.mfa.setup)}
    </Button>
  );
}

/**
 * Two-factor card: QR enroll → 6-digit OTP → recovery codes + disable. Setup
 * is a child drawer stacked on Settings (L-65): Back returns to Security, and
 * the recovery codes' own Done closes it. The codes are shown once and never again, so until the
 * person says they are saved every other exit is held (bug 43). Each staged secret takes ONE code, so a
 * refused one starts the set-up again in place: a new QR, and why under the box.
 */
function MfaCard() {
  const { t } = useTranslation(SETTINGS_NS);
  // The WHOLE query, not just `data`: `?? false` is indistinguishable from a
  // real "2FA is off", so the card used to open claiming Disabled with a Set-up
  // button while the status was still loading — and said the same thing forever
  // when the read failed. A security state has to be known before it is stated.
  const mfaStatus = useMfaStatus();
  const mfaEnabled = mfaStatus.data ?? false;
  const begin = useBeginMfaEnrollment();
  const confirm = useConfirmMfaEnrollment();
  const disable = useDisableMfa();
  const { guard, isGuarding, stepUpDialog } = useStepUpGuard();

  const [setupOpen, setSetupOpen] = useState(false);
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [restart, setRestart] = useState<MfaRestart | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [secretCopied, setSecretCopied] = useState(false);
  const setupCopy = mfaSetupCopy(recoveryCodes !== null);
  const codesHold = useRecoveryCodesHold(recoveryCodes !== null);
  const restartLine = shownRestartLine(restart, enrollment);
  const codeError = restartLine ? t(restartLine) : confirmError;

  function closeSetup() {
    setSetupOpen(false);
    setEnrollment(null);
    setCode('');
    setRecoveryCodes(null);
    setConfirmError(null);
    setRestart(null);
    setSecretCopied(false);
  }

  /** Stages a new secret; nothing is said while it waits on a step-up. */
  async function beginSetup({
    onBegun,
    onFailed,
  }: {
    onBegun?: () => void;
    onFailed: () => void;
  }) {
    // Enrollment is step-up gated; the bootstrap email-code factor is allowed
    // here (it exists exactly so a passwordless account can enroll its first
    // second factor).
    await guard(
      async () => {
        const result = await begin.mutateAsync();
        setSecretCopied(false);
        setEnrollment(result);
        onBegun?.();
      },
      { onError: onFailed },
    );
  }

  function handleStartSetup() {
    setCode('');
    setConfirmError(null);
    setRestart(null);
    setRecoveryCodes(null);
    void beginSetup({
      onBegun: () => setSetupOpen(true),
      onFailed: () => notify.error(t(SETTINGS_KEYS.security.mfa.errors.setupFailed)),
    });
  }

  async function handleSubmitCode(nextCode = code) {
    // A code typed while the next set-up is on its way belongs to the spent one.
    if (nextCode.length < 6 || isGuarding) return;
    setConfirmError(null);
    setRestart(null);
    try {
      const result = await confirm.mutateAsync(nextCode);
      setRecoveryCodes(result.recoveryCodes);
    } catch (error) {
      const line = restartLineOf(error);
      if (line === undefined) {
        setConfirmError(mapApiError(error));
        return;
      }
      setCode('');
      setRestart({ spent: enrollment, line });
      await beginSetup({
        onFailed: () => setConfirmError(t(SETTINGS_KEYS.security.mfa.errors.setupFailed)),
      });
    }
  }

  async function handleCopySecret() {
    if (!enrollment?.secret) return;
    const ok = await copySensitiveText(enrollment.secret);
    if (ok) {
      setSecretCopied(true);
      window.setTimeout(() => setSecretCopied(false), 2000);
      notify.info(t(SETTINGS_KEYS.security.recoveryCodes.clipboardNotice));
    } else {
      notify.error(t(SETTINGS_KEYS.security.mfa.errors.setupFailed));
    }
  }

  return (
    <SettingsCard
      title={t(SETTINGS_KEYS.security.mfa.title)}
      description={t(SETTINGS_KEYS.security.mfa.description)}
      action={
        <>
          {mfaStatus.isSuccess ? (
            <TonePill tone={mfaEnabled ? 'sage' : 'neutral'} dot data-testid="mfa-status">
              {mfaEnabled
                ? t(SETTINGS_KEYS.security.mfa.enabled)
                : t(SETTINGS_KEYS.security.mfa.disabled)}
            </TonePill>
          ) : null}
          {mfaStatus.isPending ? (
            <span data-testid="mfa-status-loading" className="flex">
              <SkeletonBar className="h-6 w-16" />
            </span>
          ) : null}
        </>
      }
    >
      <div>
        {mfaStatus.isPending ? (
          <span data-testid="mfa-loading" className="flex">
            <SkeletonBar shape="field" className="w-32" />
          </span>
        ) : null}
        {mfaStatus.isError ? (
          <div data-testid="mfa-error">
            <RetryError
              message={t(SETTINGS_KEYS.security.loadFailed)}
              onRetry={mfaStatus.refetch}
              isRetrying={mfaStatus.isFetching}
            />
          </div>
        ) : null}
        {/* Only once the status is KNOWN — see mfaStatus above. */}
        {mfaStatus.isSuccess ? (
          <MfaAction
            enabled={mfaEnabled}
            busy={begin.isPending || isGuarding}
            onSetUp={handleStartSetup}
            onDisable={() => setDisableOpen(true)}
          />
        ) : null}
      </div>

      <RecordDrawer
        open={setupOpen}
        onClose={() => codesHold.leave(closeSetup)}
        title={t(setupCopy.title)}
        sub={t(setupCopy.sub)}
        content={MFA_SETUP_PROFILE}
        stacked
        saveLabel={t(SETTINGS_KEYS.security.mfa.verifyEnable)}
        onSave={() => void handleSubmitCode()}
        savingLabel={t(SETTINGS_KEYS.security.stepUp.verifying)}
        // Held while the code is checked: closing then would lose the recovery codes.
        saveState={confirm.isPending ? 'saving' : 'idle'}
        saveDisabled={code.length < 6 || isGuarding}
        saveTestId="mfa-verify"
        hideFooter={recoveryCodes !== null}
        testId="mfa-setup-dialog"
      >
        {recoveryCodes ? (
          <RecoveryCodesPanel
            codes={recoveryCodes}
            onDone={closeSetup}
            acknowledged={codesHold.saved}
            onAcknowledge={codesHold.setSaved}
            refusedExits={codesHold.refusedExits}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <MfaEnrollmentSecret
              enrollment={enrollment}
              secretCopied={secretCopied}
              onCopy={() => void handleCopySecret()}
            />

            <DrawerField
              label={t(SETTINGS_KEYS.security.mfa.codeLabel)}
              htmlFor="mfa-code"
              error={codeError ?? undefined}
            >
              <TotpCodeInput
                id="mfa-code"
                value={code}
                onChange={setCode}
                onComplete={(value) => void handleSubmitCode(value)}
                invalid={codeError !== null}
                testId="mfa-code"
                aria-label={t(SETTINGS_KEYS.security.mfa.codeAria)}
              />
            </DrawerField>
          </div>
        )}
      </RecordDrawer>

      <MfaDisableConfirm
        open={disableOpen}
        onOpenChange={setDisableOpen}
        onConfirm={() =>
          // Destructive — needs a STRONG step-up window (TOTP for MFA accounts;
          // the bootstrap email code is never accepted here). RETURNED, so the
          // dialog stays open and busy until the round-trip settles.
          guard(() => disable.mutateAsync(), { allowEmailCode: false })
        }
      />

      {stepUpDialog}
    </SettingsCard>
  );
}

/** QR + copyable secret for the staged enrollment (scan or manual entry). */
function MfaEnrollmentSecret({
  enrollment,
  secretCopied,
  onCopy,
}: {
  enrollment: MfaEnrollment | null;
  secretCopied: boolean;
  onCopy: () => void;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  return (
    <>
      {enrollment?.otpauthUri ? (
        <div className="flex flex-col items-center gap-2">
          <div
            data-slot="card"
            className="bg-card flex size-44 items-center justify-center rounded-xl border p-3"
            data-testid="mfa-qr"
          >
            <QrCode data={enrollment.otpauthUri} />
          </div>
          <p className="text-muted-foreground text-center text-xs">
            {t(SETTINGS_KEYS.security.mfa.scanHint)}
          </p>
        </div>
      ) : null}

      <DrawerField label={t(SETTINGS_KEYS.security.mfa.secretLabel)} htmlFor="mfa-secret">
        <div className="flex gap-2">
          <div
            id="mfa-secret"
            dir="ltr"
            className="bg-canvas text-detail flex min-h-9 flex-1 items-center rounded-lg border px-2.5 py-1.5 font-mono break-all"
            data-testid="mfa-secret"
          >
            {enrollment?.secret}
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t(SETTINGS_KEYS.security.mfa.copySecret)}
            onClick={onCopy}
            data-testid="mfa-copy-secret"
            className={settingsRowActionClass()}
          >
            <Copy data-icon="inline-start" />
          </Button>
        </div>
        {secretCopied ? (
          <p className="text-success text-xs">
            {t(SETTINGS_KEYS.security.mfa.copiedSecret)}
          </p>
        ) : null}
      </DrawerField>
    </>
  );
}

/** Disable-2FA confirmation, extracted to keep {@link MfaCard} readable. */
function MfaDisableConfirm({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Awaited by ConfirmDialog — return the promise so it can hold its busy state. */
  onConfirm: () => void | Promise<void>;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(SETTINGS_KEYS.security.mfa.disableTitle)}
      description={t(SETTINGS_KEYS.security.mfa.disableDescription)}
      confirmLabel={t(SETTINGS_KEYS.security.mfa.disableConfirm)}
      destructive
      onConfirm={onConfirm}
    />
  );
}

/**
 * One saved credential, and its own removal.
 *
 * clinozy-be stores no user-chosen label, so the row says what the server does
 * know — whether the passkey syncs across devices, and the day it was added —
 * which is also what tells two rows of the same kind apart.
 *
 * The mutation lives HERE, not on the card: `useRemovePasskey().isPending` is
 * one flag per instance, so a card-level instance greyed out every row's button
 * while any one of them was going (SET-24). A per-row instance also gives each
 * row its own single-flight guard, so "leave the other rows enabled" cannot
 * become "the second click is silently joined to the first" (rule 1).
 */
function PasskeyRow({
  passkey,
  guard,
  isSteppingUp,
}: {
  passkey: Passkey;
  guard: ReturnType<typeof useStepUpGuard>['guard'];
  /** A re-authentication dialog is open — no row may start another. */
  isSteppingUp: boolean;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const { formatDate } = useLocaleFormat();
  const remove = useRemovePasskey();
  const label = t(
    passkey.synced
      ? SETTINGS_KEYS.security.passkeys.synced
      : SETTINGS_KEYS.security.passkeys.singleDevice,
  );
  const added = t(SETTINGS_KEYS.security.passkeys.added, {
    date: isolateText(formatDate(passkey.createdAt, { dateStyle: 'medium' })),
  });

  return (
    <SettingsListRow data-testid="passkey-row">
      <SettingsRowTile icon={Fingerprint} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body truncate font-medium" data-testid="passkey-label">
          {label}
        </span>
        <span className="text-muted-foreground truncate text-xs">{added}</span>
      </span>
      <Button
        variant="outline"
        size="icon-sm"
        className={settingsRowActionClass(true)}
        aria-label={t(SETTINGS_KEYS.security.passkeys.removeAria, {
          name: `${label}, ${added}`,
        })}
        onClick={() =>
          // Destructive — STRONG step-up only (never the email code).
          void guard(() => remove.mutateAsync(passkey.id), { allowEmailCode: false })
        }
        isLoading={remove.isPending}
        // Shared only for the ceremony: while a step-up dialog is open no row
        // may start another. A removal that is simply in flight belongs to its
        // own row and leaves the rest of the list alone.
        disabled={isSteppingUp}
        data-testid="passkey-remove"
        data-passkey-id={passkey.id}
      >
        {remove.isPending ? null : <Trash className="size-3.5" />}
      </Button>
    </SettingsListRow>
  );
}

/** Passkeys card: list + registration + revoke (FE-32). */
function PasskeysCard() {
  const { t } = useTranslation(SETTINGS_NS);
  // Same reasoning as MfaCard: an empty list is a claim ("you have no
  // passkeys"), not a neutral placeholder for one that failed to load.
  const passkeysQuery = usePasskeys();
  const passkeys = passkeysQuery.data ?? [];
  const register = useRegisterPasskey();
  const { guard, isGuarding, isSteppingUp, stepUpDialog } = useStepUpGuard();

  function addPasskey() {
    // Straight to the device prompt — there is nothing to fill in first (the
    // backend keeps no name). Registration is step-up gated; the bootstrap
    // email code is allowed (first factor). A dismissed prompt rejects the
    // mutation, which toasts the reason and re-enables this button.
    void guard(() => register.mutateAsync());
  }

  // Only rendered once the list is KNOWN — see passkeysQuery above.
  const passkeysBody =
    passkeys.length === 0 ? (
      <EmptyState
        variant="compact"
        tone="lav"
        icon={<Fingerprint />}
        title={t(SETTINGS_KEYS.security.passkeys.empty)}
        testId="passkeys-empty"
        className="py-4"
      />
    ) : (
      <SettingsList>
        {passkeys.map((passkey) => (
          <PasskeyRow
            key={passkey.id}
            passkey={passkey}
            guard={guard}
            isSteppingUp={isSteppingUp}
          />
        ))}
      </SettingsList>
    );

  return (
    <SettingsCard
      title={t(SETTINGS_KEYS.security.passkeys.title)}
      description={t(SETTINGS_KEYS.security.passkeys.description)}
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={addPasskey}
          isLoading={register.isPending}
          // One ceremony at a time: a step-up or a removal in flight holds it.
          disabled={isGuarding || isSteppingUp}
          data-testid="add-passkey"
        >
          {register.isPending ? null : <Fingerprint data-icon="inline-start" />}
          {t(SETTINGS_KEYS.security.passkeys.add)}
        </Button>
      }
    >
      <div className="flex flex-col gap-2">
        {passkeysQuery.isPending ? <PanelSkeleton testId="passkeys-loading" /> : null}
        {passkeysQuery.isError ? (
          <div data-testid="passkeys-error">
            <RetryError
              message={t(SETTINGS_KEYS.security.loadFailed)}
              onRetry={passkeysQuery.refetch}
              isRetrying={passkeysQuery.isFetching}
            />
          </div>
        ) : null}
        {passkeysQuery.isSuccess ? passkeysBody : null}
      </div>

      {stepUpDialog}
    </SettingsCard>
  );
}

/**
 * Security section — two-factor authentication (real setup/disable flow, FE-32)
 * and passkeys (list / register / revoke, FE-32). Active sessions live in their
 * own panel (FE-31), so they are no longer duplicated here.
 */
export function AccountSecurityPanel() {
  const { t } = useTranslation(SETTINGS_NS);
  const mfaStatus = useMfaStatus();
  const passkeysQuery = usePasskeys();
  // The score is a claim about the account's posture. Built from `?? false` /
  // `?? []` it reads "1 of 3 protections active" while both reads are still in
  // flight, then jumps — and stays wrong if either read failed. Show it only
  // once both are known; the cards below carry the error and the retry.
  const overviewReady = mfaStatus.isSuccess && passkeysQuery.isSuccess;
  const overviewFailed = mfaStatus.isError || passkeysQuery.isError;

  return (
    <div className="flex flex-col gap-4" data-testid="settings-section-security">
      <SettingsSectionHeader section="security" />

      {overviewReady ? (
        <SecurityOverviewCard
          mfaEnabled={mfaStatus.data}
          passkeyCount={passkeysQuery.data.length}
        />
      ) : null}
      {overviewReady || overviewFailed ? null : (
        <SettingsCard
          data-testid="security-overview-loading"
          aria-busy="true"
          title={t(SETTINGS_KEYS.security.overview.title)}
          description={t(SETTINGS_KEYS.security.overview.description)}
        >
          <div className="flex flex-col gap-2.5 py-1" aria-hidden="true">
            <SkeletonBar index={0} />
            <SkeletonBar index={1} />
            <SkeletonBar index={2} />
          </div>
        </SettingsCard>
      )}

      {/* Two independent credential features in one panel: a throw in the
          passkey list must not take two-factor management with it, and the
          reverse. */}
      <SectionErrorBoundary
        title={t(SETTINGS_KEYS.security.mfa.title)}
        testId="mfa-card-error"
      >
        <MfaCard />
      </SectionErrorBoundary>

      <SectionErrorBoundary
        title={t(SETTINGS_KEYS.security.passkeys.title)}
        testId="passkeys-card-error"
      >
        <PasskeysCard />
      </SectionErrorBoundary>
    </div>
  );
}
