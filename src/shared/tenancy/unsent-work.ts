/**
 * Writes the member already pressed Send on that live in this tab only — a chat message or a photo
 * still going out. Leaving the page asks first, and a clinic switch gives a message a moment to go
 * out under the clinic it was written in.
 *
 * `settle` waits for them, also for what is added meanwhile, `atMostMs` at the longest. It is set by
 * `guard-unsent-work.ts`, which loads with the first screen that can hold such a write: a switch
 * ships on the first paint, the waiting does not.
 */
export const unsentWork: { settle?: (atMostMs: number) => Promise<void> } = {};
