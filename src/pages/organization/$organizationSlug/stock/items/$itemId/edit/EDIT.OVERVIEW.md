# `pages/organization/$organizationSlug/stock/items/$itemId/edit` — Edit item

Route: `/organization/$organizationSlug/stock/items/$itemId/edit` — a URL-driven dialog over Clinic stock › Items (KICKOFF §4,
D24): Edit item (`S:75`) — a row's click; the row's "Use" is a popover with no URL. The route renders nothing: the Items page reads the URL and opens the
drawer over the list, so a refresh or a shared link reopens it; an unknown id leaves the list
in place with "<Record> not found" (`S:115`). Gated like the room — membership
(`organization:read`) and the `app-stock` module, after `requireOrgStatus`; without
`stock_item:update` the item opens read-only.

On clinozy-be the record is `GET /app/stock-items/:id`; the save patches only what changed with the
read's `expected_updated_at` in one `PATCH`: a changed In stock goes along as `counted_quantity` with the
stock the person saw, and the server writes it as an Adjust movement. When that stock moved since (`409
stock_changed`) nothing is saved, In stock says what it is now, and the next save counts against that. A save over someone else's (`409
record_changed`) toasts with "Reload", which reads the item again and starts the form over. Delete
(`stock_item:delete`) goes only at zero; with stock it says "adjust it to 0 first".

## Files

| File                    | Responsibility                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `edit.route.tsx`        | Route marker — exports `Component` rendering `EditStockItemPage`.                                 |
| `edit.manifest.ts`      | Manifest — `kind: 'leaf'`, permission `organization:read`, module `app-stock`, title "Edit item". |
| `EditStockItemPage.tsx` | Renders nothing — the drawer mounts on the Items page.                                            |

## Test ids

`stock-item-drawer` — the drawer the Items page opens for this URL; the route renders no element
of its own (`tooling/validate/test-ids-allowlist.txt`).
