import { type RefObject, useEffect } from 'react';

/**
 * Put focus in a code form's first field whenever the form is ready for a new entry: when it
 * appears, when it changes what it asks for, and after a refusal.
 *
 * A form disables its fields while it verifies, and a disabled field drops focus to `<body>`:
 * after a wrong code a keyboard or phone user had to find the field again. `turn` names what the
 * form is asking for right now (its mode and its refusal), so each new ask focuses once, after
 * `pending` has let the field go. An empty `turn` asks for nothing.
 */
export function useFocusWhenReady(
  formRef: RefObject<HTMLElement | null>,
  { pending, turn }: { pending: boolean; turn: string },
): void {
  useEffect(() => {
    if (pending || turn === '') return;
    formRef.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [formRef, pending, turn]);
}
