# Limit list — lane five

The situations that can really happen after each fix, written before the code. Each gets one small real test after its
build and before the merge. No server save changes, so "two people at once" on the server does not arise.

| #    | Bug | Situation                                                                            | Proof                                                                                                           |
| ---- | --- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| 21-a | 21  | The form is open in a tab that is hidden when the update arrives, a critical one too | `check.test.ts`: hidden tab, shown again, critical update                                                       |
| 21-b | 21  | Text typed outside a drawer: chat, patient note, set-up, sign-in code                | `kept-drafts`, `AuthEmailPanel`, `MfaForm`, `BugReport`, `StockUsePopover` tests; set-up through the guard test |
| 21-c | 21  | The update removed the drawer's own code file                                        | `stale-chunk-recovery`, `LazyOverlay` tests; `check.test.ts` after "Later"                                      |
| 21-d | 21  | The form is closed while its save or a photo is still being sent                     | `fetch-client`, `unsent-work`, `useUploadQueueStore` (a failed photo), `notify-deferred` (Undo) tests           |
| 22-a | 22  | Slow internet: Send pressed before the details arrive                                | `ChatColumn.channel`, `useContacts` tests                                                                       |
| 22-b | 22  | A channel picked or text typed before the details arrive                             | `ChatColumn.channel` test                                                                                       |
| 22-c | 22  | A role that may not read the details, or the read fails                              | `ChatColumn.channel`, `PatientActivity`, `AppointmentForm`, `useContacts` tests                                 |
| 22-d | 22  | A colleague changes the number's mark while the chat is open                         | `ChatColumn.channel`, `useContacts` (within a minute) tests                                                     |
| 23-a | 23  | Two tabs save one after the other, the second never told of the first                | `useDevicePrefsStore.tabs` test; two real tabs in the browser                                                   |
| 23-b | 23  | Another person signs in on the same browser                                          | `useDevicePrefsStore.tabs` test                                                                                 |
| 23-c | 23  | The browser's storage is full, blocked, or holds old data                            | `useDevicePrefsStore.tabs`, `persistAcrossTabs` tests                                                           |
| 24-a | 24  | Months with 4, 5 and 6 rows on a low phone                                           | Browser: every day and count hit at 390 × 844, 390 × 664, 360 × 640, 320 × 568, 667 × 375                       |
| 24-b | 24  | A notice or the cookie card is showing                                               | Browser: the cookie card and a notice at the same sizes; page tests                                             |
| 24-c | 24  | A role that may not book; long words; right-to-left                                  | `AppointmentsToolbar` tests; browser: 11 languages at five widths                                               |
| 25-a | 25  | The phone is turned with a half-filled form                                          | `record-drawer-low-window` test; browser: text, focus and place after each turn                                 |
| 25-b | 25  | Drawers with their own scrolling part (Stock check, chat beside the form)            | Browser: Stock check, and the chat beside the form for a lead, a task, an appointment                           |
