# ADR 0005 — Server-side copy/move via SP.MoveCopyUtil

**Status:** accepted (validated offline only, not on a tenant)

## Context

Copying or moving files by download and upload costs bandwidth and loses
server-side behavior. `SP.MoveCopyUtil` does it on the server, across sites.

## Decision

- One **source transport per site**; the call is made from the source web.
- The **destination is allowlisted** by server-relative URL.
- **No retry.** A write is sent once.
- An **ambiguous result** (network failure, timeout, throttling after send)
  requires reconciliation: read source and destination before doing anything
  else.

## Why

Repeating a move that may already have happened can duplicate or overwrite
files.

## Consequences

The caller owns reconciliation and keeps one transport per source site.
