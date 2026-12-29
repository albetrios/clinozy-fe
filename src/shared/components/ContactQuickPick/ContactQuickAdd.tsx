import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import type { ContactScope } from '@/shared/api/app/contacts-api.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { appPhoneProblem } from '@/shared/app/app-phone-field.ts';
import {
  DrawerField,
  DrawerInput,
  DrawerPhoneInput,
} from '@/shared/components/DrawerField/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { Spinner } from '@/shared/components/ui/spinner.tsx';
import {
  CONTACT_EDITOR_KEYS,
  CONTACT_HANDLE_MAX,
} from '@/shared/forms/ContactEditor/index.ts';
import { ChevronLeft, UserPlus } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  CONTACT_QUICK_PICK_ADD_KEYS,
  CONTACT_QUICK_PICK_KEYS,
  CONTACT_QUICK_PICK_NS,
  CONTACT_QUICK_PICK_TEST_IDS,
} from './contact-quick-pick.constants.ts';
import { QUICK_ADD_NAME_MAX, type QuickAddDraft } from './contact-quick-pick-query.ts';
import type { QuickAddOutcome } from './quick-add-question.ts';
import { QuickAddAsk } from './QuickAddAsk.tsx';
import { useQuickAddRun } from './use-quick-add-run.ts';

const K = CONTACT_QUICK_PICK_KEYS.quickAdd;
const IDS = CONTACT_QUICK_PICK_TEST_IDS;

/** Props for {@link ContactQuickAdd}. */
export interface ContactQuickAddProps {
  /** What the search held — the fields start from it. */
  draft: QuickAddDraft;
  /** A new contact (default) or a new patient — the title's and the button's words. */
  scope?: ContactScope;
  /** "Add contact" also needs a 10-digit mobile (New lead: the lead cannot be made without one). */
  requirePhone: boolean;
  /** The checked values; a promise holds the button busy until it settles, or asks first. */
  onAdd: (draft: QuickAddDraft) => QuickAddOutcome | Promise<QuickAddOutcome>;
  /** "More details": the full contact editor, from these values. */
  onMoreDetails?: (draft: QuickAddDraft) => void;
  /** Whether anything is typed here and not added yet — `false` again once it is gone. */
  onTyping?: (typing: boolean) => void;
  /** "Back to search" — the search keeps what was typed. */
  onBack: () => void;
  testId: string;
}

/**
 * The contact picker's inline quick add (change-contact-quick-pick D8): Name and Mobile (+91)
 * prefilled from the search, the focus on the first empty one; ↵ in either field adds. One line
 * on a wide card; on a narrow one Name, then Mobile beside the Add button drawn as its glyph
 * (change-compact-contact-picker D10). "Add
 * contact" checks a name ("Add a name") and the mobile — ten digits when one is required ("Add
 * a 10-digit mobile"), or when one is typed ("Mobile needs 10 digits"). While the host's add is
 * on its way (a patient being registered) the button spins and a second press waits; a failed
 * add leaves the fields as they are. A host may ask something first ({@link QuickAddQuestion}):
 * its answers show under the fields until one is pressed or what is typed changes.
 */
export function ContactQuickAdd({
  draft,
  scope = 'everyone',
  requirePhone,
  onAdd,
  onMoreDetails,
  onTyping,
  onBack,
  testId,
}: ContactQuickAddProps) {
  const { t } = useTranslation(CONTACT_QUICK_PICK_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const words = CONTACT_QUICK_PICK_ADD_KEYS[scope];
  const id = useId();
  const [name, setName] = useState(draft.name);
  const [phone, setPhone] = useState(draft.phone);
  const [instagram, setInstagram] = useState(draft.instagram);
  // A handle typed in the search opens its own field (change-natural-contact-search D4).
  const withHandle = draft.instagram !== '';
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  // The first empty field takes the focus: the search filled the other.
  useEffect(() => {
    (draft.name ? phoneRef : nameRef).current?.focus();
  }, [draft.name]);

  const typing = Boolean(name.trim() || phone || instagram.trim());
  useEffect(() => {
    onTyping?.(typing);
    return () => onTyping?.(false);
  }, [onTyping, typing]);

  const values = (): QuickAddDraft => ({
    name: name.trim().slice(0, QUICK_ADD_NAME_MAX),
    phone,
    instagram: instagram.trim(),
  });
  const valid = (): boolean => {
    if (!name.trim()) {
      notify.warning(t(K.addName));
      nameRef.current?.focus();
      return false;
    }
    const problem = requirePhone || phone ? appPhoneProblem(phone) : null;
    if (problem) {
      const lengthMessage = requirePhone ? K.needMobile : K.mobileDigits;
      notify.warning(t(problem === 'start' ? K.mobileStart : lengthMessage));
      phoneRef.current?.focus();
      return false;
    }
    return true;
  };

  const { adding, question, run } = useQuickAddRun(JSON.stringify(values()));

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!adding && valid()) void run(() => onAdd(values()));
      }}
      aria-labelledby={`${id}-title`}
      data-testid={IDS.quickAdd(testId)}
      className="animate-reveal @container flex flex-col gap-2.5 p-3"
    >
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t(K.back)}
          title={t(K.back)}
          onClick={onBack}
          data-testid={IDS.quickAddBack(testId)}
          className="text-muted-foreground -ms-1"
        >
          <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
        </Button>
        <span id={`${id}-title`} className="text-body font-semibold">
          {t(words.newPerson)}
        </span>
        {onMoreDetails ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onMoreDetails(values())}
            data-testid={IDS.quickAddMore(testId)}
            className="text-foreground-soft ms-auto"
          >
            {t(K.more)}
          </Button>
        ) : null}
      </div>
      {/*
        Name · Mobile · Add in one row — the who editor's grid; on a narrow card Name takes the
        first line and Mobile shares the second with Add (change-compact-contact-picker D10). With
        a handle: Name · Mobile, then Instagram · Add.
      */}
      <div
        className={cn(
          'grid items-end gap-2 @max-[480px]:grid-cols-[minmax(0,1fr)_auto]',
          withHandle
            ? 'grid-cols-[minmax(0,1fr)_minmax(150px,190px)]'
            : 'grid-cols-[minmax(0,1fr)_minmax(150px,190px)_auto]',
        )}
      >
        <DrawerField
          label={t(K.name)}
          htmlFor={`${id}-name`}
          className="@max-[480px]:col-span-2"
        >
          <DrawerInput
            ref={nameRef}
            id={`${id}-name`}
            value={name}
            maxLength={QUICK_ADD_NAME_MAX}
            autoComplete="off"
            placeholder={t(K.namePlaceholder)}
            onChange={(event) => setName(event.currentTarget.value)}
            data-testid={IDS.quickAddName(testId)}
          />
        </DrawerField>
        <DrawerField
          label={t(K.mobile)}
          htmlFor={`${id}-mobile`}
          className={cn(withHandle && '@max-[480px]:col-span-2')}
        >
          <DrawerPhoneInput
            ref={phoneRef}
            id={`${id}-mobile`}
            value={phone}
            onChange={setPhone}
            aria-invalid={appPhoneProblem(phone) === 'start' || undefined}
            data-testid={IDS.quickAddMobile(testId)}
          />
        </DrawerField>
        {withHandle ? (
          <DrawerField
            label={tApp(APP_KEYS.channels.instagram)}
            htmlFor={`${id}-instagram`}
          >
            <DrawerInput
              id={`${id}-instagram`}
              capitalize={false}
              value={instagram}
              maxLength={CONTACT_HANDLE_MAX}
              autoComplete="off"
              placeholder={t(CONTACT_EDITOR_KEYS.handlePlaceholder)}
              onChange={(event) => setInstagram(event.currentTarget.value)}
              data-testid={IDS.quickAddInstagram(testId)}
            />
          </DrawerField>
        ) : null}
        {/* On a narrow card the button is its glyph, so the mobile keeps its width; its name stays. */}
        <Button
          type="submit"
          aria-busy={adding || undefined}
          title={t(words.submit)}
          data-testid={IDS.quickAddSubmit(testId)}
          className={cn(
            '@max-[480px]:w-9 @max-[480px]:px-0',
            withHandle && 'justify-self-end',
          )}
        >
          {adding ? <Spinner /> : <UserPlus aria-hidden="true" />}
          <span className="@max-[480px]:sr-only">{t(words.submit)}</span>
        </Button>
      </div>
      <QuickAddAsk
        question={question}
        disabled={adding}
        onAnswer={(answer) => void run(answer.run)}
        testId={testId}
      />
    </form>
  );
}
