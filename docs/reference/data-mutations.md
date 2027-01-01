# Data Mutations — Optimistic Updates & Write UX

How write mutations behave in clinozy-fe: when a mutation patches the cache
**optimistically** (instant UI, auto-rollback) versus when it stays
**non-optimistic** (waits on the server and must show an **in-progress** state).

All write mutations go through `useAppMutation`
([`src/shared/hooks/useAppMutation`](../../src/shared/hooks/useAppMutation)), which
owns the toast + invalidation + optional optimistic patch in one place. Server
state is never mirrored into Zustand — TanStack Query is the single owner.

## Policy (what we follow going forward)

Every new write mutation picks exactly one of two modes:

| Mode               | Use when…                                                                                                                              | Requirement                                                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Optimistic**     | The change is a **safe in-place patch** of an already-cached list: a **removal** (filter by `id`) or a **field update** (map by `id`). | Use `useAppMutation`'s `optimistic` (single-key list) or `optimisticInfinite` (cursor-paginated list) config. Auto-rolls back on error. Reconciles via `invalidateKeys`. |
| **Non-optimistic** | **Creates** (need a temp id + server-id reconciliation), or any shape we can't safely guess.                                           | **Must surface an in-progress state** — wire `mutation.isPending` to a disabled button + spinner. Reconciles via `invalidateKeys`.                                       |

Rules that always hold:

- **Never leave a write with no feedback.** Optimistic = the row changes
  instantly; non-optimistic = the trigger shows `isPending`. One or the other.
- **Optimistic is for removals and field-patches only.** Do **not** optimistically
  insert created rows — the temp-id/real-id swap is error-prone (ghost/duplicate
  rows). Creates are non-optimistic + in-progress.
- **Errors always surface.** `useAppMutation` maps the error to a toast; optimistic
  mutations additionally restore the pre-mutation snapshot so the UI never lies
  after a failed write.
- **Reconcile, don't trust the guess.** Always pass `invalidateKeys` so the
  server's truth replaces the optimistic patch on success.

## The `optimistic` API

For a list cached under **one** key — the plain `useQuery` shape.

```ts
export function useRevokeSession() {
  return useAppMutation({
    mutationFn: (id: string) => api.revokeSession(id),
    invalidateKeys: [sessionsQueryKey],
    optimistic: {
      queryKey: sessionsQueryKey,
      // (previousCache, vars) => nextCache
      update: (previous: Session[] | undefined, id) =>
        previous?.filter((session) => session.id !== id),
    },
    successMessage: i18n.t(/* … */),
  });
}
```

Lifecycle: **cancel** in-flight refetches → **snapshot** the cache → **patch** it
→ on error **restore the snapshot** → on success **invalidate** to reconcile.

## The `optimisticInfinite` API — cursor-paginated lists

A `useCursorList` / `useInfiniteQuery` list does **not** live under one key: search and
sort are part of the key, so the same rows are cached once per param variant, and the
rows themselves sit inside `data.pages[].rows`. `optimistic` would patch one variant
and leave every other one still showing the row it just removed. `optimisticInfinite`
is the same idea with two differences — `queryKey` is a **prefix** matching every
cached variant, and `update` patches **one page's rows**, applied to every page of
every match:

```ts
export function useRevokeApiKey() {
  const orgId = useOrganizationStore((s) => s.organizationId);
  return useAppMutation({
    mutationFn: (keyId: string) => orgApi.revokeApiKey(keyId),
    invalidateKeys: [orgQueryKeys.apiKeys(orgId)],
    optimisticInfinite: {
      queryKey: orgQueryKeys.apiKeys(orgId),
      // (rowsOfOnePage, vars) => nextRows
      update: (rows: ApiKey[], keyId) => rows.filter((key) => key.id !== keyId),
    },
    successMessage: i18n.t(/* … */),
  });
}
```

Rollback snapshots **every matched variant**, not just one. The configs are not
combined: `optimisticInfinite` is checked first, so a hook that sets both never
reaches the single-key path.

## The `optimisticQueries` API — one record shown in several shapes

Some records are cached in more than one shape at once: an appointment sits in the
Agenda's pages (`data.pages[].rows`), in a calendar range (a plain array) and in its
own drawer (one record). `optimisticQueries` patches **every** cached query under a
prefix, whatever it holds — `update` maps one cached value and returns it unchanged
when there is nothing to patch (a day count, a slot list). Every match is snapshotted
and restored on error, like `optimisticInfinite`; it is checked after it and before
the single-key path, so pass one optimistic config per hook.

```ts
export function useMoveAppointment() {
  return useAppMutation({
    mutationFn: ({ appointment, route }, action) =>
      moveAppointment({ appointmentId: appointment.id, route, ...action }),
    invalidateKeys: APPOINTMENT_WRITE_KEYS,
    optimisticQueries: {
      queryKey: [...appointmentQueryKeys.all, organizationId],
      // (oneCachedValue, vars) => nextValue — pages, lists and the record alike
      update: (data, { appointment, route }) =>
        withAppointmentStatus(data, appointment.id, MOVE_STATUSES[route]),
    },
  });
}
```

## Single-flight: one write per set of variables

`useAppMutation` wraps `mutate` / `mutateAsync` in a latch, so a second call fired with
the **same variables** while the first is still running joins the in-flight promise
instead of starting a second write. `disabled={isPending}` cannot guarantee that on its
own — `isPending` only becomes true after React re-renders, so the control stays live
for the frame after the first click. The latch is a ref, so it flips synchronously
inside the first call. Keep `disabled={isPending}` as the visible affordance; this is
the correctness net underneath it.

Three properties to know before relying on it:

- **The key is the serialized variables, never the hook instance.** One settings panel
  funnels every row's write through a single hook instance, so an instance-wide latch
  joined member B's removal to member A's still-running one — B's `DELETE` was never
  sent. Variables are serialized depth-first with object keys sorted, so
  `{ membershipId, role }` and `{ role, membershipId }` are recognised as one write.
- **Only true duplicates join.** Different variables are different writes and each gets
  its own request. Variables with no faithful text form (a callback, a `Map`, a `Set`, a
  class instance, a cycle) key to "no identity" and always start their own request —
  guessing at a key is exactly how one write gets swallowed by an unrelated one.
- **Each caller still gets its own callbacks.** What a duplicate joins is the
  **request**; the per-call `onSuccess` / `onError` / `onSettled` handed to
  `mutate(vars, { … })` still run, once each, off the joined promise. A row that clears
  a busy flag in `onSettled` would otherwise stay locked for the rest of the session
  after a double tap.

That last property is why a flow that says something itself needs its own lock. A second press
inside the first render joins the request, and then both calls raise their toast — two "… used ·
Undo" for one use, the second Undo refused (fix-lane-eight-edge-cases, bug 95). A form saves through
`useDrawerSave` / `useSaveAttempt`, which take the lock; any other "write, then toast / move on"
runs through [`useSingleFlight`](../../src/shared/hooks/useSingleFlight): `once(row.id, () =>
write.mutateAsync(vars, { onSuccess }))`.

They also run when the screen that started the write is gone. A late answer still says what was saved
and files what belongs to the record, but its "close" must not move the page opened since: a way out
that a save takes asks [`useIsStillAt`](../../src/shared/hooks/useIsStillAt) first — every dialog
route's `close` does (fix-patient-file-edge-cases, bug 62). A save whose form has gone is never still
there, even when the same address is open again: the form's `done({ run })` tells `useIsStillAt` so.
An answer that opens something new (a smart note's prescription) asks `useIsUncovered`: a drawer or
Settings opened over the page meanwhile stays. What was typed must not go with a move that is not made — the smart note gives its medicines back —
and words read over another page name whose they are. A drawer that stays open while its URL
moves to another record names the record in `useDrawerSession(open, subject)`, so it starts empty.

## A failed save: known, unknown, and never twice

- **Offline fails at once.** Writes run with `networkMode: 'always'` (`queryClient.ts`), so a save
  without internet says so instead of staying on "Saving…".
  A read a person waits on — a save's first step, "Reload", a print — goes through `readNow`
  (`queryClient.ts`): a plain `queryClient.query` pauses offline and never answers.
  `readBeforeSaving` is the same for a save's first step: its failure says nothing was saved.
- **"Not saved" is said only when it is known** — the server refused or failed the write, or the
  request never left (`REQUEST_NOT_SENT`). A dropped connection, a timeout or a gateway error is
  unknown (`isOutcomeUnknown`): the drawer says "Not sure it was saved".
- **A form that makes one record passes `oneRecord: true`** to its create hook. A failed attempt's
  idempotency key is kept for the next one **whatever the values**: when the first attempt had
  landed, clinozy-be refuses the corrected one (`422 idempotency_key_reuse`,
  `isEarlierSaveLanded`) instead of writing a second record. The kept key lives as long as the
  hook, so mount the hook with the form; where it outlives one opening, pass the opening's own name
  instead of `true` (`InviteMemberDialog`). Never set it on a hook whose calls act on different
  records — a list's row action, or a first step such as the contact of a new booking.
- **Someone else saved first** (`409 record_changed`): the cached record is marked old, and the
  toast offers "Reload". An open form is never refreshed under the person's text; closing it
  refreshes the lists. A person's contact is joined instead of started over: "Reload" keeps what was
  typed and brings the other person's changes in (`joinContactEdits`, `use-contact-save.ts`). A field
  both changed keeps what was typed here and shows the other value under it ("Someone else saved: …",
  `fieldsChangedByBoth`), so the next save replaces it knowingly. The booking form's name edit reads
  the contact as it saves: a newer name is shown first, and the next Save goes ahead.
- **A question before a save** ("Is this right?" on an expiry already past) is `useDrawerSave`'s
  `ask`: it runs after the form's checks, a toast's Retry passes it too, and nothing is sent until
  the answer calls `go`.
- **One save at a time per form** — [`useSaveAttempt`](../../src/shared/hooks/useSaveAttempt),
  which `useDrawerSave`, the appointment form, the lead drawers and the contact editor share: a new save, a success or
  closing the form takes the old "Retry" away. A save that fails after its form closed only says how
  it ended. `notifyError` words a write whose answer was lost as unknown;
  a screen that builds its own words uses `mapWriteError`.

## Invalidation is fired, not awaited

`invalidateKeys` is dispatched in `onSuccess` without `await`: the keys are marked stale
synchronously and refetch in the background. Awaiting `invalidateQueries` would hold
`isPending` true until every active observer had finished refetching — so a button
bound to it spins through the write **and** every list that depends on it. The lists
have their own `isFetching`; the button's job ends with the write.

## In-progress for non-optimistic writes

Every mutation hook returns TanStack Query's `isPending`. Non-optimistic triggers
**must** consume it:

```tsx
<Button
  type="submit"
  disabled={inviteMember.isPending}
  isLoading={inviteMember.isPending}
>
  {inviteMember.isPending ? t('common.sending') : t('invite.send')}
</Button>
```

## Deferred removal with undo — `useDeferredRowRemoval`

Destructive row removals in the organization panels do not fire on confirm. They go
through [`useDeferredRowRemoval`](../../src/shared/hooks/useDeferredRowRemoval), which
drops the row from every cached variant of the list **immediately**, shows the shared
undo toast, and sends the write once the window closes (5s in Settings, 10s in the Users
room) — or as soon as the screen, the session or the page goes. It serves the Users room
(`UserDeleteConfirm`, Roles & access), the shared `LeaveClinicConfirm` (the Users room and
Settings › Account) and both org panels (`OrganizationMembersPanel`, `OrganizationRolesPanel`).

What it owns that a mutation's own `optimisticInfinite` patch cannot:

- **The row leaves at schedule time.** A mutation patches in `onMutate`, at the end of the
  window — so the toast read "Removing Sam…" while Sam sat in the table, untouched.
- **Undo and a refusal both restore the row**, from the site recorded at schedule time.
- **Undo is keyed per row, not per cache.** Each schedule records where its own row sat
  (page index, plus the ids that followed it as a re-insert anchor) and restores only
  that row, so overlapping removals commute in any order.
- **A confirmed removal is always sent** (bug 31). It lives in `pending-removals.ts`, not in
  the component. When the screen goes (another tab of the room, another room, Settings
  closed) it is sent at once; on a reload or a close, in `pagehide`, with a `keepalive`
  request the browser finishes without the page; on a clinic switch or a sign-out, first and
  under the clinic it was confirmed in (`unsentWork.sendHeld`; waited for 10s and 3s at
  most). Hiding the tab sends nothing: Undo still works when the person comes back.
- **A leave outlives its screen** (bug 206). It is the one removal the screen going does not
  send: Settings › Account raises it, and closing Settings keeps its full 10s Undo. The page
  going, a clinic switch and a sign-out still send it as above, so no timer is left behind.
- **It is said only once it is true.** "Removing <name>…" stays until clinozy-be has
  answered, then "<name> removed". Only a 404 counts as done — someone else was first. A 409
  means busy and is asked again with a new key, except the one that says somebody holds the
  role (`role_has_members`). A refusal puts the row back and says why. Without an answer it is
  asked again, for ten minutes at most, after a look that nothing changed. A session that ended
  first says nothing about the removal: the note stays.
- **A leave goes last.** Any other removal of the clinic is sent and answered before it.
- **A note on the device covers what no page can** (`removal-notes.ts`): the browser died, the
  answer never came. It holds ids, a reason code, the time of the confirm and the row's own
  `updated_at` / `joined_at`, never a name or a typed note, from the confirm until the answer. On
  the next start in that clinic by the same person (`useUnfinishedRemovals` →
  `resume-removals.ts`) each is looked up first: gone, or added again since (same membership id,
  another `joined_at`) is dropped without a word; exactly as confirmed and under ten minutes old
  is finished and said; anything else is only told. A Web Lock per removal keeps two tabs from sending the same one.

The caller names what goes (`kind`: `member`, `invitation`, `role`, `leave`) with its `reason`,
and both messages; it passes no write of its own, so the request can leave in the same task the
page is told to go. What must follow a removal (a leave moves the session on) goes into
`afterRemoved`, which a switch or a sign-out skips.

## Delete with a reason, Undo through restore — the clinic rooms

The clinic contract soft-deletes **at once** and restores on Undo
(`DELETE /<resource>/:id` with `{ reason, note }`, then `POST …/restore` within 10s —
`schema-routes.md:1546`), so it does not use `useDeferredRowRemoval`. Its confirm is
[`ConfirmDialog`](../../src/shared/components/ConfirmDialog) with `reason`: an end panel
from `md`, a bottom sheet below, the `delete_reason` chips and a note ("Other" needs
one). `onConfirm({ reason, note })` runs the delete — optimistic, so the row hides at
once — and must return its promise: a 422 on the reason or note shows at the field and
the confirm stays open. Given `reason.undo`, a confirmed delete raises
`notify.undo("<name> removed", { onUndo })` — "Undo" for `UNDO_TOAST_DURATION_MS`
(10s) — and `onUndo` runs the restore. A reason the schema lacks (Leads' "Spam") is
stored as `other` with its label leading the note.

## Current inventory (snapshot — 2026-09-24)

**Optimistic** (instant, auto-rollback) — all safe removals + field-patches:

| Domain        | Mutation                                                                                   | Mode                             |
| ------------- | ------------------------------------------------------------------------------------------ | -------------------------------- |
| Roles         | `useUpdateRole`                                                                            | `optimisticInfinite`             |
| API keys      | `useRenameApiKey`, `useRevokeApiKey`                                                       | `optimisticInfinite`             |
| Members       | `useUpdateMember`                                                                          | `optimisticInfinite`             |
| Sessions      | `useRevokeSession`                                                                         | `optimistic`                     |
| Passkeys      | `useRemovePasskey`                                                                         | `optimistic`                     |
| Webhooks      | `useDeleteWebhook`                                                                         | `optimistic`                     |
| Offerings     | `useDeleteOffering`                                                                        | `optimistic`                     |
| Leads         | `useDeleteLead` (every cached list page at once)                                           | `optimisticInfinite`             |
| Offers        | `useSetOfferActive`, `useDeleteOffer`                                                      | `optimistic`                     |
| Clinic stock  | `useDeleteStockItem`, `useDeleteStockPurchase`, `useDeleteStockVendor` (each list's pages) | `optimisticInfinite`             |
| Appointments  | `useMoveAppointment` (Agenda, calendars and drawer at once)                                | `optimisticQueries`              |
| Tasks         | `useTaskOutcome`, `useSnoozeTask`, `useDeleteTask` (every cached list's pages at once)     | `optimisticInfinite`             |
| Task rules    | `useSaveTaskRuleSettings` (the Rules popover's switches)                                   | `optimistic`                     |
| Payments      | `useDeletePayment`, `useDeleteCredit` (every cached ledger or Pending page at once)        | `optimisticInfinite`             |
| Notifications | `useMarkNotificationRead`                                                                  | hand-rolled on raw `useMutation` |

The cursor-paginated panels (members, roles, API keys) are `optimisticInfinite`; the
single-key lists are `optimistic`. `useMarkNotificationRead` is the one write that does
**not** go through `useAppMutation` — it patches and rolls back the list and the unread
count by hand, so it has none of the shared toast, single-flight or rollback machinery
described above. Removing a member, cancelling an invitation, deleting a role and leaving a clinic
wait behind the undo toast instead (`useDeferredRowRemoval`, above).

**Non-optimistic** (must show in-progress) — creates + shapes we can't safely patch:

- **Creates:** `useInviteMember`, `useCreateRole`, `useCreateApiKey`, `useCreateWebhook`, `useRegisterPasskey`, `useCreateOffering`, `useCreateOffer`, `useCreateLead`, `useBookAppointment` (a new booking or a Copy), `useCreateContact` (a new person before their booking)
- **Clinic saves and restores:** `useUpdateOffering`, `useUpdateOffer`, `useUpdateLead`, `useUpdateAppointment` (the drawer shows "Saving…"; sends `expected_updated_at`), `useRestoreOffering`, `useRestoreOffer`, `useRestoreLead` (the Undo of the Reason confirm's "removed" toast — the row returns with the refetch), `useReinstateAppointment` (a cancelled booking back to Scheduled, `POST …/reinstate`)
- **Appointment status:** one route per move (`useMoveAppointment`, optimistic) and `useCancelAppointment` (not optimistic); clinozy-be has a way back for two of them, so only their toasts carry Undo — a check-in's runs `undo-check-in`, a cancel's `reinstate`
- **Lead ownership:** `useClaimLead`, `useAssignLead`, `useReleaseLead`, `useSetLeadInvolved` — clinozy-be has no undo for a claim, an assign or a release, so their toasts carry none, and neither does a status save's "<name> → <status>" (`useUpdateLead`)
- **Contacts:** `useUpdateContact` (the lead drawer's Edit contact; sends `expected_updated_at`, a `409 record_changed` offers Reload)
- **Tasks:** `useCreateTask` (New task, What's next), `useReassignTask` (a lead's task moves its lead too), `useRestoreTask` (the Undo of a deleted task's toast) — clinozy-be has no way back for an outcome, a snooze or a reassign, so their toasts carry no Undo (Q7); an outcome, a booking write and a floor check-in read the tasks again once the server's rules have run (`useRefreshTasksAfterRules`, D81 T7)
- **Payments and invoices:** `useReceivePayment`, `usePayExpense`, `useCreateInvoice`, `useCreateCredit` (creates); `useUpdatePayment`, `useUpdateInvoice`, `useUpdateCredit` (send `expected_updated_at`; a `409 record_changed` offers Reload); `useDeleteInvoice` (the drawer's Reason confirm) and `useRestorePayment`, `useRestoreInvoice`, `useRestoreCredit` (the Undo of a deleted row's toast); `useReversePayment` (a closed day's entry — answers the `reversal`), `useSettleCredit` (Give back, Got it back, Use on a bill), and Day close's `useAcceptOpeningCash`, `useCloseDay`, `useReopenDay` — clinozy-be has no way back for a reverse, a settlement or a day's close, so their toasts carry no Undo. Medical › Payments deletes and restores through the same `useDeletePayment` / `useRestorePayment`.
- `useResendInvitation` (clinozy-be sets the new expiry), `useMarkAllNotificationsRead`, `useUpdateNotificationPreferences`, `useUpdateOrganization`, billing/MFA

> **Invitations ride on memberships.** clinozy-be has no invitation list: an invite is
> created as an `INVITED` membership (`POST .../memberships`), so `useInviteMember` (a
> create — hence non-optimistic) refreshes the members list, and each invited row
> carries its live invitation (`invitation: { id, expires_at }`). Resend and cancel act
> on the membership: `useResendInvitation` (`POST .../memberships/:membership_id/invitation/resend`,
> an expired invitation included) and `useDeferredRowRemoval` with `kind: 'invitation'`
> (`DELETE .../memberships/:membership_id/invitation`, which revokes the invitation **and**
> removes the invited membership). Cancel is never `kind: 'member'` — deleting
> the membership alone would leave the invitation unrevoked, so the invitee's link would
> answer "not found" instead of "revoked". Resend needs `membership:update`, cancel
> `membership:delete`. See the docstrings in
> [`useInvitations.ts`](../../src/shared/hooks/useInvitations/useInvitations.ts).
>
> The inventory drifts as hooks are added — the **policy** above is the durable
> contract. When adding or changing a mutation, classify it and update this table.

## The read side — `useAppQuery`

Reads go through [`useAppQuery`](../../src/shared/hooks/useAppQuery) — `useQuery` with
this app's failure policy attached. **A failed fetch is loud by default.** The
`QueryCache` only toasts for a query that sets `meta.notifyOnError`, and across `src/`
exactly zero call sites set it: a 500 on a list left the panel rendering its _empty_
state, so "nothing here" and "we could not load this" looked identical. `useAppQuery`
defaults the flag on, which inverts that — silence is now opted into, in code, with a
reason beside it. The toast is de-duped per query hash, so a shared query several
panels mount still surfaces once.

Pass `notifyOnError: false` only when the failure is already visible in place (a
`QueryBoundary`, a `RetryError`, an inline failure row) and say so in a comment at the
call site. `useCursorList` takes the same flag for cursor-paginated lists, defaulted
the same way — which is the mirror of `useAppMutation`'s `notifyOnError`, so reads and
writes answer the same question the same way.

**One failure shape, two places.** A read that failed with nothing to show is a
`LoadFailure` (`shared/errors/load-failure.ts`): the reason, and "Try again" unless the
member has no access ("This page isn’t open to your role"). `RetryError` draws it. It stays,
busy, while the read is tried again (`hasFailed`), so it goes before any skeleton.

- A room's list: `useListLoadError` (or `useRoomList`) answers `{ rows, failure }`. The
  room draws `failure` where its rows would be, never its empty text; rows already on
  screen stay under one toast with "Retry" (none when the member has no access).
- A drawer a link opens: `useDialogRouteRecord` answers `failure`, and
  `RecordDrawerPending` draws it in the skeleton's place.

## Testing requirement

Optimistic mutations carry a real failure-mode risk: a broken rollback would leave
a failed write looking applied. So any optimistic path must be covered by:

1. **patch-kept-on-success** — the cache reflects the patch after the request resolves.
2. **rollback-on-error** — the cache returns to its exact pre-mutation state, and the error toast fires.

The shared mechanism is tested in
[`useAppMutation.test.tsx`](../../src/shared/hooks/useAppMutation/useAppMutation.test.tsx);
hook-specific cache shapes should be covered in the hook's own test.

## Related

- `agent-os/rules/fe-api-data-patterns.mdc` — data-layer patterns (this is the canonical detail).
- `agent-os/skills/fe-http-forms-errors/SKILL.md` — form mutation + error UX checklist.
- [`reference/frontend-platform.md`](frontend-platform.md) — platform kernel (queryClient defaults).
