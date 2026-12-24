// Member lookups shared across features.
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

// Credentials (sub-step F): the default signature title (Steps 11/12).
export const DEFAULT_CREDENTIALS = "DCW";
export const CREDENTIALS_MAX = 20;

// A member's credentials, "DCW" when unset.
export function credentialsOf(member: Pick<Doc<"members">, "credentials">): string {
  return member.credentials ?? DEFAULT_CREDENTIALS;
}

// The display name of an already-loaded member, or null.
export async function nameOfMember(ctx: QueryCtx, member: Doc<"members">): Promise<string | null> {
  return (await ctx.db.get("users", member.userId))?.name ?? null;
}

// A member's display name in this org, or null.
export async function memberName(ctx: OrgCtx, memberId: Id<"members">): Promise<string | null> {
  const member = await ctx.db.get("members", memberId);
  if (member === null || member.orgId !== ctx.orgId) return null;
  return await nameOfMember(ctx, member);
}
