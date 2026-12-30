/** Whether the way out running now belongs to a form that has gone. */
let formLeft = false;

/**
 * Whether the save whose outcome is being handled belongs to a form the member has left: the page
 * may have the same address again by now — a second new patient — so its path says nothing
 * (bug 62). Read by `useIsStillAt`; true only inside {@link runForForm}.
 */
export function isFormLeft(): boolean {
  return formLeft;
}

/**
 * Run what a landed save closes, moves or says, knowing whether its form is still there. Only the
 * run itself is told: something it starts later asks for itself.
 */
export function runForForm(isMounted: boolean, run: () => void): void {
  const outer = formLeft;
  formLeft = !isMounted;
  try {
    run();
  } finally {
    formLeft = outer;
  }
}
