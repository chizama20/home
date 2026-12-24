# ADR 0001 — `getOwned` returns NOT_FOUND, not FORBIDDEN, for other orgs' docs

**Status:** Accepted  
**Date:** 2026-11-06  
**Step:** 3

## Context

When a Convex function fetches a document by ID (e.g. `homes.get({ homeId })`), two outcomes are possible if the document doesn't belong to the caller's org:

- The document doesn't exist at all.
- The document exists, but belongs to a different org.

A naïve implementation distinguishes these cases and throws `FORBIDDEN` for the second. That leaks information: a client can determine that a document ID exists somewhere in the system even without being its owner.

## Decision

`getOwned` throws `NOT_FOUND` for both outcomes — missing document and wrong-org document. The caller never learns that a document exists in another org.

```ts
export async function getOwned<...>(ctx, id, orgId) {
  const doc = await ctx.db.get(id);
  if (doc === null || doc.orgId !== orgId) {
    throw appError("NOT_FOUND", "Not found");   // same error either way
  }
  return doc;
}
```

## Consequences

- Cross-org probing returns the same error as a genuinely missing ID — no information leakage.
- Legitimate "not my doc" cases can't be distinguished from "doesn't exist" on the client. The client mapper treats both as 404-equivalent, which is correct.
- Internal code that needs to distinguish the two cases must call `ctx.db.get` directly and inspect the result before calling `getOwned`.
