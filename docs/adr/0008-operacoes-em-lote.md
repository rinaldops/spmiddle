# ADR 0008 — Bulk operations are a separate, opt-in client

**Status:** accepted (`packages/sharepoint-batch`)

## Context

Deleting thousands of items one request at a time is slow and quickly reaches
the per-user request limit. SharePoint offers `/_api/$batch`, but one HTTP 200
may carry failed operations and nothing is rolled back.

## Decision

- **Separate client.** `createBatchClient({ transport })` must be created on
  purpose. `request`, the list client and every other client are unchanged; no
  flag alters their behaviour.
- **Every item has a result.** `deleteItems` resolves with
  `{ id, ok, status, message? }` per item, in order. A response without one
  result per operation raises `invalid-response` (outcome unknown).
- **Creation and update.** `createItems` returns the created ids in the order
  sent. `updateItems` uses `MERGE` with the exact ETag of each item; `*` is
  refused. Neither inherits the exception below.
- **Permanent and unconditional.** `deleteItems` uses `DELETE` with `If-Match: *`: no
  recycle bin and no version check. This is a deliberate exception to the exact
  ETag rule, limited to this client.
- **One request per call, never retried.** At most 1000 items: on a tenant,
  1001 operations were refused as a whole with HTTP 400.

## Time limit

Measured on a tenant: a batch of 1000 creations ran for about 90 s, created the
first 863 items and answered HTTP 500 for the other 137, none of which was
created. A batch of 1000 deletions took 77 to 89 s, close to the same limit.
Creation costs about 0.1 s per item, so callers should send a few hundred at most.

## Consequences

Callers own confirmation, checkpoints and splitting above 1000 items. If the
connection drops, up to 1000 items have an unknown outcome.
