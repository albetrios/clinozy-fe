import { type RefObject, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { occurrenceKeys } from '@/lib/occurrence-keys.ts';
import {
  CONFIRM_BUTTON_CLASS,
  type ConfirmLayout,
  ConfirmPanel,
} from '@/shared/components/ConfirmDialog/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';

import {
  RX_NS,
  RX_PAD_HOLD_KEYS as K,
  RX_PAD_HOLD_TEST_IDS as ID,
} from './rx-pad-hold.constants.ts';

/** Props of {@link RxPadHold}. */
export interface RxPadHoldProps {
  open: boolean;
  /** How many Pad lines name a medicine. */
  readable: number;
  /**
   * How many of them the prescription has room for (its 30): all of them → "Add and save"; some →
   * "Add the N that fit", which adds those and saves nothing; none → only "Save without them".
   */
  fits: number;
  /** The Pad's lines that name no medicine, as written: said, never added. */
  unreadable: readonly string[];
  /** How many lines the Pad holds past the ones it reads ({@link readMax}): said, never added. */
  unread: number;
  /** How many lines the Pad reads. */
  readMax: number;
  /** "Add and save" (or, when not all fit, "Add the N that fit" with no save). */
  onAdd: () => void;
  /** "Save without them". */
  onWithout: () => void;
  /** ×, Esc, the backdrop: back to writing, nothing saved. */
  onDismiss: () => void;
}

/** The hold's two answers: "Save without them", then "Add and save" when any line fits. */
function rxPadHoldFooter(
  layout: ConfirmLayout,
  {
    withoutRef,
    addRef,
    withoutLabel,
    addLabel,
    onWithout,
    onAdd,
  }: {
    withoutRef: RefObject<HTMLButtonElement | null>;
    /** Null when no Pad line fits: only "Save without them" is offered. */
    addRef: RefObject<HTMLButtonElement | null> | null;
    withoutLabel: string;
    addLabel: string;
    onWithout: () => void;
    onAdd: () => void;
  },
) {
  return (
    <>
      <Button
        ref={withoutRef}
        type="button"
        variant="outline"
        onClick={onWithout}
        data-testid={ID.without}
        className={CONFIRM_BUTTON_CLASS[layout]}
      >
        {withoutLabel}
      </Button>
      {addRef ? (
        <Button
          ref={addRef}
          type="button"
          onClick={onAdd}
          data-testid={ID.add}
          className={CONFIRM_BUTTON_CLASS[layout]}
        >
          {addLabel}
        </Button>
      ) : null}
    </>
  );
}

/**
 * "3 medicines in the Pad are not added yet" (bug 158): asked when a save finds lines in the Rx
 * Pad — "Add and save" or "Save without them"; lines that name no medicine are listed, and lines
 * past the ones the Pad reads are counted. Closing it goes back to writing. In the shared confirm frame (`ConfirmPanel`).
 */
export function RxPadHold({
  open,
  readable,
  fits,
  unreadable,
  unread,
  readMax,
  onAdd,
  onWithout,
  onDismiss,
}: RxPadHoldProps) {
  const { t } = useTranslation(RX_NS);
  const addRef = useRef<HTMLButtonElement>(null);
  const withoutRef = useRef<HTMLButtonElement>(null);
  const adds = fits > 0;
  const fitsAll = fits >= readable;
  // A line written twice is "·2"
  const lineKeys = occurrenceKeys(unreadable);
  return (
    <ConfirmPanel
      open={open}
      onDismiss={onDismiss}
      title={readable > 0 ? t(K.title, { count: readable }) : t(K.titleUnread)}
      description={
        <div className="text-body text-muted-foreground-strong text-pretty">
          {readable === 0 ? t(K.descriptionUnread) : null}
          {readable > 0 && fitsAll ? t(K.description) : null}
          {readable > 0 && !fitsAll ? (
            <span data-testid={ID.fits}>
              {fits > 0
                ? t(K.fitsSome, { count: fits, max: readMax })
                : t(K.fitsNone, { max: readMax })}
            </span>
          ) : null}
        </div>
      }
      // The answer that loses nothing
      initialFocusRef={adds ? addRef : withoutRef}
      testId={ID.dialog}
      footer={(layout) =>
        rxPadHoldFooter(layout, {
          withoutRef,
          addRef: adds ? addRef : null,
          withoutLabel: t(K.without),
          addLabel: fitsAll ? t(K.add) : t(K.addSome, { count: fits }),
          onWithout,
          onAdd,
        })
      }
    >
      {unreadable.length > 0 ? (
        <div data-testid={ID.unreadable} className="flex flex-col gap-1.5">
          <p className="text-detail text-muted-foreground">
            {t(K.unreadable, { count: unreadable.length })}
          </p>
          <ul className="flex flex-col gap-1">
            {unreadable.map((line, index) => (
              <li
                key={lineKeys[index]}
                dir="auto"
                className="bg-muted text-body rounded-md px-2 py-1 font-mono"
              >
                {line}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {unread > 0 ? (
        <p data-testid={ID.unread} className="text-detail text-muted-foreground">
          {t(K.unread, { count: unread, max: readMax })}
        </p>
      ) : null}
    </ConfirmPanel>
  );
}
