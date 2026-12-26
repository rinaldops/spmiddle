# ADR 0006 — ACL writes are opt-in

**Status:** accepted (`packages/sharepoint-permissions`; validated offline
only, not on a tenant)

## Context

Changing permissions can expose or lock out content.

## Decision

- Writes require `allowWrites: true`; otherwise `acl-writes-disabled` is raised
  with no request.
- **Inheritance is never broken implicitly.** `assignRole`/`removeRole` re-read
  `HasUniqueRoleAssignments` and fail with `inheritance-active`.
  `breakInheritance` is explicit and always copies the assignments and keeps
  subscopes.
- **No elevation.** Calls run with the current user's session and rights.

## Why

A permission change should never be a side effect.

## Consequences

Making an object unique is a separate, deliberate step. Inheritance can still
change between the re-read and the write.
