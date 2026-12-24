# ADR 0003 — `auditLog.actorId` is `Id<"members">`, not `Id<"users">`

**Status:** Accepted  
**Date:** 2026-11-06  
**Step:** 3

## Context

An audit log row needs to record who performed an action. Two candidates:

**A — `userId` (`Id<"users">`):** the auth identity, shared across all orgs.  
**B — `memberId` (`Id<"members">`):** the caller's role record in the specific org.

## Decision

Use `Id<"members">` (`actorId`).

Reasons:
- The audit log is org-scoped (`orgId` on every row). The *who* should also be org-scoped. A `userId` with no org context is less meaningful in an audit trail for org admins.
- `Member` carries role and status at the time of the action — useful context even after the user's role changes.
- `Member` is never deleted (only deactivated), so the foreign key never becomes a dangling reference within the org's lifetime.
- Getting from `actorId` to a display name is one extra join (member → user), which is acceptable for an audit viewer.

## Consequences

- Reading the audit log requires a join to `members` then `users` to display the actor's name.
- If a member is later deactivated, their historical audit rows remain valid and readable.
- Functions writing audit rows must have a resolved `member` in ctx — which the `orgMutation`/`adminMutation` wrappers guarantee.
