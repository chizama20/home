// The view grant and resident visibility (Step 10a,
// docs/step-10-phase0-domain-model.md §6, §7.1).
//
// Queries can't write, so a screen first calls an open mutation
// (residents.openList / openProfile) that logs the view with the caller's
// Convex Auth session. Every resident-scoped query then requires a row for
// (session, kind, home or resident) written by this member, in a session
// whose document still exists. No resident data reaches a session that
// hasn't logged a view.
//
// Session lifetime in @convex-dev/auth 0.0.100: sign-out deletes the
// session document; expiry deletes nothing (an expired session's document
// stays, and only its refresh fails). So the open mutations also refuse a
// session past its expirationTime, and queries, which can't read the clock,
// rely on the 1-hour JWT expiring.
import { getAuthSessionId } from "@convex-dev/auth/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getOwned } from "./access";
import { appError } from "./errors";
import type { Checked } from "./residentRules";

type OrgCtx = QueryCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

const NO_GRANT = "Open the resident again";

// The caller's Convex Auth session document, or null once signed out (a
// JWT can outlive its session).
async function sessionOf(ctx: QueryCtx): Promise<Doc<"authSessions"> | null> {
  const sessionId = (await getAuthSessionId(ctx)) as Id<"authSessions"> | null;
  if (sessionId === null) throw appError("UNAUTHENTICATED", "You need to sign in");
  return await ctx.db.get("authSessions", sessionId);
}

// For the open mutations (they can read the clock): signed out or expired
// means sign in again.
async function requireSession(ctx: MutationCtx): Promise<Id<"authSessions">> {
  const session = await sessionOf(ctx);
  if (session === null || session.expirationTime < Date.now()) {
    throw appError("UNAUTHENTICATED", "You need to sign in");
  }
  return session._id;
}

// For the grants (queries): a deleted session grants nothing (§6.2).
async function requireGrantSession(ctx: QueryCtx): Promise<Id<"authSessions">> {
  const session = await sessionOf(ctx);
  if (session === null) throw appError("FORBIDDEN", NO_GRANT);
  return session._id;
}

// Writes one access row for the caller's session.
export async function logAccess(
  ctx: MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> },
  entry:
    | { kind: "list"; homeId: Id<"homes"> }
    | { kind: "profile"; homeId: Id<"homes">; residentId: Id<"residents"> }
    | {
        kind: "document_view" | "document_download";
        homeId: Id<"homes">;
        residentId: Id<"residents">;
        documentId: Id<"residentDocuments">;
      },
): Promise<void> {
  const sessionId = await requireSession(ctx);
  await ctx.db.insert("residentAccessLog", {
    orgId: ctx.orgId,
    memberId: ctx.member._id,
    sessionId,
    ...entry,
  });
}

// True when this member logged the home's list in this session.
async function listRowExists(ctx: OrgCtx, sessionId: Id<"authSessions">, homeId: Id<"homes">): Promise<boolean> {
  const row = await ctx.db
    .query("residentAccessLog")
    .withIndex("by_sessionId_and_kind_and_homeId", (q) =>
      q.eq("sessionId", sessionId).eq("kind", "list").eq("homeId", homeId),
    )
    .first();
  return row !== null && row.memberId === ctx.member._id;
}

// openList's dedupe check (one list row per session per home).
export async function hasListRow(
  ctx: MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> },
  homeId: Id<"homes">,
): Promise<boolean> {
  return await listRowExists(ctx, await requireSession(ctx), homeId);
}

export async function requireListGrant(ctx: OrgCtx, homeId: Id<"homes">): Promise<void> {
  if (!(await listRowExists(ctx, await requireGrantSession(ctx), homeId))) throw appError("FORBIDDEN", NO_GRANT);
}

export async function requireResidentGrant(ctx: OrgCtx, residentId: Id<"residents">): Promise<void> {
  const sessionId = await requireGrantSession(ctx);
  const row = await ctx.db
    .query("residentAccessLog")
    .withIndex("by_sessionId_and_kind_and_residentId", (q) =>
      q.eq("sessionId", sessionId).eq("kind", "profile").eq("residentId", residentId),
    )
    .first();
  if (row === null || row.memberId !== ctx.member._id) throw appError("FORBIDDEN", NO_GRANT);
}

const isAdmin = (ctx: OrgCtx) => ctx.member.role === "admin";

// A home of the org whose residents the caller may list: any home for
// admins (archived registers included), active homes for staff.
export async function getListableHome(ctx: OrgCtx, homeId: Id<"homes">): Promise<Doc<"homes">> {
  const home = await getOwned(ctx, "homes", homeId);
  if (home.archivedAt !== undefined && !isAdmin(ctx)) throw appError("NOT_FOUND", "Not found");
  return home;
}

// An active home of the org: where residents can move in.
export async function getActiveHome(ctx: OrgCtx, homeId: Id<"homes">): Promise<Doc<"homes">> {
  const home = await getOwned(ctx, "homes", homeId, "homeId");
  if (home.archivedAt !== undefined) throw appError("NOT_FOUND", "Not found", "homeId");
  return home;
}

// A resident the caller may see, with their home. Admins see every
// resident of the org; staff only current residents of active homes. Any
// other read is NOT_FOUND, so staff can't learn a record exists.
export async function getVisibleResident(
  ctx: OrgCtx,
  residentId: Id<"residents">,
): Promise<{ resident: Doc<"residents">; home: Doc<"homes"> }> {
  const resident = await getOwned(ctx, "residents", residentId);
  const home = await getOwned(ctx, "homes", resident.homeId);
  if (!isAdmin(ctx) && (resident.status !== "current" || home.archivedAt !== undefined)) {
    throw appError("NOT_FOUND", "Not found");
  }
  return { resident, home };
}

// The value of a passed check, or VALIDATION with its fixed-text message.
// `rename` points a date error at the form's own field (moveToHome's
// "movedOn").
export function valueOf<T>(result: Checked<T>, rename?: "movedOn"): T {
  if (!result.ok) throw appError("VALIDATION", result.message, rename ?? result.field);
  return result.value;
}

// One page size for every paginated resident query.
export const RESIDENT_PAGE_MAX = 100;

export function checkPageSize(numItems: number): void {
  if (numItems > RESIDENT_PAGE_MAX) throw appError("VALIDATION", "Ask for fewer rows at once");
}
