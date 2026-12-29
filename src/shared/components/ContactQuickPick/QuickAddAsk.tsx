import { Button } from '@/shared/components/ui/button.tsx';

import { CONTACT_QUICK_PICK_TEST_IDS } from './contact-quick-pick.constants.ts';
import type { QuickAddQuestion } from './quick-add-question.ts';

/** What the host asks before it adds, under the quick add's fields, with a button per answer. */
export function QuickAddAsk({
  question,
  disabled,
  onAnswer,
  testId,
}: {
  question: QuickAddQuestion | null;
  disabled: boolean;
  onAnswer: (answer: QuickAddQuestion['answers'][number]) => void;
  testId: string;
}) {
  return (
    <>
      {/* Always there, so a question that arrives is read out; empty, it takes no room. */}
      <output
        data-testid={CONTACT_QUICK_PICK_TEST_IDS.quickAddQuestion(testId)}
        className="text-foreground-soft block text-xs text-pretty empty:-mt-2.5"
      >
        {question?.text}
      </output>
      {question ? (
        <div className="flex flex-wrap gap-2">
          {question.answers.map((answer) => (
            <Button
              key={answer.id}
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => onAnswer(answer)}
              data-testid={CONTACT_QUICK_PICK_TEST_IDS.quickAddAnswer(testId, answer.id)}
            >
              {answer.label}
            </Button>
          ))}
        </div>
      ) : null}
    </>
  );
}
