import { useEffect, useState } from 'react';

import { revealInView } from '@/lib/reveal-in-view.ts';
import { drawerFieldErrorId } from '@/shared/components/DrawerField/index.ts';

/** Why a form refused to save, and the field it is about. */
export interface FormProblem<Field extends string> {
  /** The id of the field's control — an input, or the group around a checklist. */
  field: Field;
  message: string;
}

/**
 * What one field shows is wrong, and where the person is taken to read it.
 *
 * Every `report` is a new problem, so pressing save again on the same mistake moves there again: the
 * focus goes to the field (the first control of a checklist) and its error scrolls into view. The
 * error line carries `drawerFieldErrorId(field)`. `messageOf` is a field's own message, if any.
 */
export function useFormProblem<Field extends string>() {
  const [problem, setProblem] = useState<FormProblem<Field> | null>(null);

  useEffect(() => {
    if (!problem) return;
    const field = document.getElementById(problem.field);
    const control = field?.matches('input')
      ? field
      : (field?.querySelector<HTMLElement>('button, input') ?? null);
    control?.focus({ preventScroll: true });
    revealInView(control);
    // Last: above a checklist, so the control alone would leave it off the top.
    revealInView(document.getElementById(drawerFieldErrorId(problem.field)));
  }, [problem]);

  return {
    report: (field: Field, message: string) => setProblem({ field, message }),
    clear: () => setProblem(null),
    /** The person changed `field`: its problem is over, another field's stays. */
    clearField: (field: Field) =>
      setProblem((current) => (current?.field === field ? null : current)),
    messageOf: (field: Field) => (problem?.field === field ? problem.message : undefined),
  };
}
