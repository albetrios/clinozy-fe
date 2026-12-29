import { useState } from 'react';

import type { QuickAddOutcome, QuickAddQuestion } from './quick-add-question.ts';

/**
 * A quick add's one write at a time, and the question its host asked first. The question stands
 * for the values it was asked about (`about`): another name or mobile drops it.
 */
export function useQuickAddRun(about: string) {
  const [adding, setAdding] = useState(false);
  const [asked, setAsked] = useState<{
    about: string;
    question: QuickAddQuestion;
  } | null>(null);
  const run = async (work: () => QuickAddOutcome | Promise<QuickAddOutcome>) => {
    if (adding) return;
    setAdding(true);
    try {
      const question = await work();
      setAsked(question ? { about, question } : null);
    } catch {
      // The host said why; the fields stay for another try, which looks everything up again.
      setAsked(null);
    } finally {
      setAdding(false);
    }
  };
  return { adding, question: asked?.about === about ? asked.question : null, run };
}
