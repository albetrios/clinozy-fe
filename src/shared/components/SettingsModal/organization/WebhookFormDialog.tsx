import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  createWebhookSchema,
  updateWebhookSchema,
  type Webhook,
} from '@/shared/api/webhook-contracts.ts';
import {
  DrawerChips,
  DrawerField,
  DrawerFieldError,
  drawerFieldErrorId,
  DrawerInput,
} from '@/shared/components/DrawerField/index.ts';
import { EmptyState } from '@/shared/components/EmptyState/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import {
  SETTINGS_NOTES_KEYS,
  SETTINGS_NOTES_NS,
} from '@/shared/components/SettingsModal/settings-notes.constants.ts';
import { SkeletonBar } from '@/shared/components/SkeletonRows/index.ts';
import { mapWriteError } from '@/shared/errors/errorHandler.ts';
import { apiErrorReason } from '@/shared/errors/HttpError.ts';
import { FormError } from '@/shared/forms/FormError/index.ts';
import { useWebhookEvents } from '@/shared/hooks/useWebhookEvents/index.ts';
import { useCreateWebhook, useUpdateWebhook } from '@/shared/hooks/useWebhooks/index.ts';
import { Zap } from '@/shared/icons/index.ts';

import { useFormProblem } from './use-form-problem.ts';

/**
 * Two fields, the events a chip group of many: a heavy field, so the drawer
 * takes the everyday 680px (`_patterns.md:28`).
 */
const WEBHOOK_FORM_PROFILE = { fieldCount: 2, hasHeavyField: true } as const;

/** clinozy-be's `reason` on the 409 for a URL another webhook of the clinic already has. */
const WEBHOOK_URL_IN_USE_REASON = 'webhook_url_in_use';

const URL_ID = 'webhook-url';
const EVENTS_ID = 'webhook-events';

/** Props for {@link WebhookFormDialog}. */
export interface WebhookFormDialogProps {
  /** Whether the drawer is open. */
  open: boolean;
  /** Called when the drawer wants to open or close. */
  onOpenChange: (open: boolean) => void;
  /** The webhook being edited, or `null` to create a new one. */
  webhook: Webhook | null;
}

/**
 * Create or edit a webhook — one form for both, because the fields are identical:
 * a child drawer stacked on Settings (L-65), whose Back returns to Integrations.
 *
 * @remarks
 * The event checklist comes from `GET /notify/webhook-events`, never a client-side list.
 * That is load-bearing rather than tidy: clinozy-be's `CreateWebhookDto` validates `events`
 * only as an array of strings, so a stale client list produces webhooks the API accepts and
 * then never delivers. The checklist is disabled while the catalog is loading and renders a
 * retry when it fails, so a webhook can never be saved against an empty guess.
 *
 * Editing sends only `url` and `events`. Omitting `secret` tells clinozy-be to keep the existing
 * signing key, so an edit never silently breaks a receiver's signature verification.
 *
 * @param props - Open state, the close handler, and the webhook to edit (or `null`).
 *
 * @example
 * <WebhookFormDialog open={open} onOpenChange={setOpen} webhook={editing} />
 */
export function WebhookFormDialog({
  open,
  onOpenChange,
  webhook,
}: WebhookFormDialogProps) {
  const { t } = useTranslation(SETTINGS_NS);
  const { t: tNotes } = useTranslation(SETTINGS_NOTES_NS);
  const integrations = SETTINGS_KEYS.panels.integrations;
  const catalog = useWebhookEvents();
  const create = useCreateWebhook();
  const update = useUpdateWebhook();

  const isEdit = webhook !== null;
  // Seeded once, at mount. The panel gives this drawer a fresh `key` every time it opens, so
  // editing a second row never shows the first row's values and a cancelled edit never leaks
  // into the next open — without an effect that writes state during render.
  const [url, setUrl] = useState(() => webhook?.url ?? '');
  const [events, setEvents] = useState<string[]>(() =>
    webhook ? [...webhook.events] : [],
  );
  /** What the server refused, about the webhook as a whole. */
  const [error, setError] = useState<string | null>(null);
  /** What is wrong with one field — said beside it, until that field is changed. */
  const problem = useFormProblem<typeof URL_ID | typeof EVENTS_ID>();
  const urlError = problem.messageOf(URL_ID);
  const eventsError = problem.messageOf(EVENTS_ID);
  // The URL takes focus on open, as it did when this was a dialog.
  const urlRef = useRef<HTMLInputElement>(null);

  const isPending = isEdit ? update.isPending : create.isPending;

  function close() {
    onOpenChange(false);
  }

  function submit() {
    const schema = isEdit ? updateWebhookSchema : createWebhookSchema;
    const parsed = schema.safeParse({ url, events });
    setError(null);
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      if (issue?.path[0] === 'events') {
        problem.report(EVENTS_ID, tNotes(SETTINGS_NOTES_KEYS.webhookEventsRequired));
        return;
      }
      problem.report(
        URL_ID,
        tNotes(
          issue?.code === 'too_big'
            ? SETTINGS_NOTES_KEYS.webhookUrlTooLong
            : SETTINGS_NOTES_KEYS.webhookUrlInvalid,
        ),
      );
      return;
    }
    problem.clear();
    const onError = (cause: unknown) => {
      if (apiErrorReason(cause) === WEBHOOK_URL_IN_USE_REASON) {
        problem.report(URL_ID, t(integrations.webhookUrlInUse));
      } else setError(mapWriteError(cause));
    };

    if (isEdit && webhook) {
      update.mutate(
        { id: webhook.id, input: parsed.data },
        { onSuccess: close, onError },
      );
      return;
    }
    create.mutate(parsed.data, { onSuccess: close, onError });
  }

  // A running write holds every exit (the drawer never closes mid-save), so the
  // ×, Back, Esc and the backdrop cannot abandon it.
  return (
    <RecordDrawer
      open={open}
      onClose={close}
      title={t(isEdit ? integrations.editWebhookTitle : integrations.addWebhookTitle)}
      sub={t(
        isEdit ? integrations.editWebhookDescription : integrations.addWebhookDescription,
      )}
      content={WEBHOOK_FORM_PROFILE}
      stacked
      initialFocusRef={urlRef}
      saveLabel={t(submitLabelKey({ isEdit, isPending: false }))}
      savingLabel={t(submitLabelKey({ isEdit, isPending: true }))}
      onSave={submit}
      saveState={isPending ? 'saving' : 'idle'}
      saveTestId="webhook-save"
      dismissTestId="webhook-cancel"
      dirty={
        url.trim() !== (webhook?.url ?? '') || !sameEvents(events, webhook?.events ?? [])
      }
      testId="webhook-form-dialog"
    >
      <DrawerField
        label={t(integrations.payloadUrlLabel)}
        htmlFor={URL_ID}
        error={urlError}
        errorTestId="webhook-url-error"
      >
        <DrawerInput
          ref={urlRef}
          id={URL_ID}
          inputMode="url"
          capitalize={false}
          autoComplete="url"
          spellCheck={false}
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            problem.clearField(URL_ID);
          }}
          aria-invalid={urlError ? true : undefined}
          aria-describedby={urlError ? drawerFieldErrorId(URL_ID) : undefined}
          placeholder={t(integrations.webhookUrlPlaceholder)}
          data-testid="webhook-url"
        />
      </DrawerField>
      <DrawerField label={t(integrations.eventsLabel)}>
        {/* Above the events, whose list grows past the screen. */}
        <DrawerFieldError
          id={drawerFieldErrorId(EVENTS_ID)}
          message={eventsError}
          testId="webhook-events-required"
        />
        <div id={EVENTS_ID}>
          <WebhookEventChecklist
            catalog={catalog}
            selected={events}
            describedBy={eventsError ? drawerFieldErrorId(EVENTS_ID) : undefined}
            onChange={(next) => {
              setEvents(next);
              problem.clearField(EVENTS_ID);
            }}
          />
        </div>
      </DrawerField>
      {/*
        The same error card the sign-in form and the step-up drawer use — a bare red
        line under the events reads as a caption, not as the thing that went wrong.
      */}
      <FormError message={error} data-testid="webhook-error" />
    </RecordDrawer>
  );
}

/** Whether two event lists name the same events, in any order. */
const sameEvents = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((event) => right.includes(event));

/** Which of the four footer labels the submit button shows. */
function submitLabelKey({ isEdit, isPending }: { isEdit: boolean; isPending: boolean }) {
  const integrations = SETTINGS_KEYS.panels.integrations;
  if (isEdit) {
    return isPending ? integrations.savingWebhook : integrations.saveWebhook;
  }
  return isPending ? integrations.creating : integrations.createWebhook;
}

/**
 * The subscribe checklist — a drawer's chip field (pick any; a picked chip
 * carries its boxed check, picks kept in the order they were made) — with its
 * own loading / error / empty states.
 */
function WebhookEventChecklist({
  catalog,
  selected,
  describedBy,
  onChange,
}: {
  catalog: ReturnType<typeof useWebhookEvents>;
  selected: string[];
  /** The id of what is wrong with the choice, read with the group's name. */
  describedBy: string | undefined;
  onChange: (events: string[]) => void;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const integrations = SETTINGS_KEYS.panels.integrations;

  if (catalog.isPending) {
    return (
      <span data-testid="webhook-events-loading" className="flex">
        <SkeletonBar shape="field" className="h-16" />
      </span>
    );
  }

  // A failed catalog must not read as "there are no events" — that would invite saving a
  // webhook subscribed to nothing.
  if (catalog.isError) {
    return (
      <div data-testid="webhook-events-error">
        <RetryError
          message={t(integrations.eventsLoadFailed)}
          onRetry={catalog.refetch}
          isRetrying={catalog.isFetching}
        />
      </div>
    );
  }

  if (catalog.rows.length === 0) {
    return (
      <EmptyState
        variant="compact"
        tone="plum"
        icon={<Zap />}
        title={t(integrations.eventsEmpty)}
        testId="webhook-events-empty"
        className="py-4"
      />
    );
  }

  return (
    <DrawerChips
      multiple
      ordered
      describedBy={describedBy}
      label={t(integrations.eventsLabel)}
      options={catalog.rows.map((entry) => ({
        value: entry.event,
        label: entry.event,
        hint: entry.description,
      }))}
      value={selected}
      onChange={onChange}
      testId="webhook-event"
    />
  );
}
