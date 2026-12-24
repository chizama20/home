# ADR 0002 — `orgId` supplied by the client, consumed and verified by the wrapper

**Status:** Accepted  
**Date:** 2026-11-06  
**Step:** 3

## Context

Org-scoped Convex functions need to know which org the caller is acting on. Two approaches:

**A — Server-side resolution:** look up the caller's membership from the auth token, derive `orgId` from that. Works only when a user belongs to exactly one org.

**B — Client-supplied arg:** the client passes `orgId`; the wrapper verifies the caller is an active member before proceeding.

This app allows a user to belong to more than one org (via invite, Step 4). A server-side-only approach breaks when a user has multiple memberships — the server can't know which org the UI is currently showing.

## Decision

Clients pass `orgId` as an explicit arg to every org-scoped function. The `orgQuery`/`orgMutation` wrappers consume it (the handler never sees it in `args`), verify active membership, verify the org is approved, and inject `{ userId, orgId, member, org }` into `ctx`.

The wrapper rejects the call with `FORBIDDEN` if the caller is not an active member of the supplied `orgId`. Passing a valid ID for another org has no effect other than a `FORBIDDEN` error.

## Consequences

- A user with memberships in orgs A and B can operate in either, using the same function signatures — the UI passes the correct `orgId`.
- The client cannot act on behalf of an org it's not a member of; the server enforces this for every call.
- Functions that are inherently pre-auth or cross-org (e.g. `orgs.create`, `orgs.myMemberships`) do not use the wrappers and take no `orgId` arg.
- All future org-scoped functions must accept `orgId` from the client. This is a convention that must be maintained or the access layer breaks.
