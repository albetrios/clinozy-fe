/**
 * What a host asks before its quick add makes anyone (their patient file was deleted: reopen it,
 * or a new one?) — nothing is made until one of the answers is pressed.
 */
export interface QuickAddQuestion {
  text: string;
  answers: readonly {
    /** The answer's test id part (`reopen`). */
    id: string;
    label: string;
    /** Does it; a rejection has said why, and asks nothing further. */
    run: () => Promise<void>;
  }[];
}

// biome-ignore lint/suspicious/noConfusingVoidType: a host's plain `() => void` add is one too
/** A quick add's outcome: done — nothing — or a question first. */
export type QuickAddOutcome = QuickAddQuestion | undefined | void;

/** Runs `done` once a quick add is: now, or after whichever answer to its question. */
export function whenAdded(
  outcome: QuickAddOutcome,
  done: () => void,
): QuickAddQuestion | undefined {
  if (!outcome) {
    done();
    return undefined;
  }
  return {
    ...outcome,
    answers: outcome.answers.map((answer) => ({
      ...answer,
      run: async () => {
        await answer.run();
        done();
      },
    })),
  };
}
