# ADR 0007 — Field edit and delete

**Status:** accepted (`createFieldClient`; validated offline only, not on a
tenant)

## Context

Provisioning is additive. Editing and deleting fields is not, and SharePoint
often returns no ETag for fields.

## Decision

- Edit and delete live in `createFieldClient`, outside the provisioning
  manager.
- **Deletion is permanent** and requires `confirmInternalName`. Built-in,
  sealed, hidden, read-only and `Title` fields are refused.
- Before writing, the field is re-read and `schemaXml` compared
  (`concurrency-conflict` if different).
- The exact ETag is used when returned; otherwise, as an **exception**,
  `If-Match: *` (`allowWildcardEtag`).
- No retry.

## Why

Comparing `schemaXml` is the available substitute for a missing ETag.

## Consequences

A **residual race** remains: a change made between the re-read and a wildcard
write is overwritten or deleted.
