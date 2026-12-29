import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';

import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWERS_NS,
} from '../../medical-drawers.constants.ts';

const K = MEDICAL_DRAWER_KEYS.pastExpiry;

/** One expiry month already past, as the question names it. */
export interface PastExpiryLine {
  /** The medicine — and its batch, where the form holds one medicine. */
  name: string;
  /** "MM/YY". */
  expiry: string;
}

/**
 * "Is this right?" before goods or a medicine are saved with an expiry month already past (bug 87):
 * usually a slip of the year, sometimes a pack that did come expired. Each medicine and its month
 * is named in the dialog's description, so a screen reader says it as the question opens; "Change it" goes back to the form, "Yes, save it" saves. The same dates are asked
 * about once, so a save that failed and is tried again does not ask twice.
 *
 * @returns `ask` for `useDrawerSave`'s own `ask` — true once the question is up — and the
 * `question` to render beside the drawer.
 */
export function usePastExpiryQuestion(): {
  ask: (lines: readonly PastExpiryLine[], go: () => void) => boolean;
  question: ReactNode;
} {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const [asked, setAsked] = useState<{
    lines: readonly PastExpiryLine[];
    go: () => void;
  } | null>(null);
  const [confirmed, setConfirmed] = useState('');
  const words = [
    ...new Set((asked?.lines ?? []).map((line) => t(K.line, isolateValues({ ...line })))),
  ];
  return {
    ask: (lines, go) => {
      if (lines.length === 0 || JSON.stringify(lines) === confirmed) return false;
      setAsked({ lines, go });
      return true;
    },
    question: (
      <ConfirmDialog
        open={asked !== null}
        onOpenChange={(open) => {
          if (!open) setAsked(null);
        }}
        title={t(K.title)}
        description={
          <>
            {t(K.body)}
            <ul className="text-foreground mt-3 flex max-h-[40dvh] flex-col gap-1 overflow-y-auto font-medium">
              {words.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        }
        confirmLabel={t(K.confirm)}
        cancelLabel={t(K.change)}
        testIds={{
          dialog: 'past-expiry-confirm',
          cancel: 'past-expiry-change',
          accept: 'past-expiry-save',
        }}
        onConfirm={() => {
          if (!asked) return;
          setConfirmed(JSON.stringify(asked.lines));
          asked.go();
        }}
      />
    ),
  };
}
