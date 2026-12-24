// A signature snapshot on a signed record (shared by Steps 11 and 12;
// docs/step-12-phase0-domain-model.md §3.4). The name and title are stored
// as they were at signing, so a later rename never alters a signed record.
// `at` is server time (Date.now() in the mutation), never a client value.
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { appError } from "./errors";
import { nameOfMember } from "./members";

export const SIGNATURE_NAME_MAX = 80;
export const SIGNATURE_TITLE_MAX = 60;

export const signatureMethodValidator = v.union(v.literal("tap_confirm"), v.literal("typed_name"));

export const signatureValidator = v.object({
  memberId: v.id("members"),
  // ≤ SIGNATURE_NAME_MAX: the member's display name at signing.
  name: v.string(),
  // ≤ SIGNATURE_TITLE_MAX: defaultSignerTitle unless the signer edits it.
  title: v.string(),
  at: v.number(),
  // tap_confirm: "I confirm this is accurate" plus a tap; typed_name: the
  // signer typed their name.
  method: signatureMethodValidator,
});

export type Signature = Infer<typeof signatureValidator>;

export type SignatureMethod = Infer<typeof signatureMethodValidator>;

// Titles when a member has no credentials set.
export const STAFF_TITLE = "DCW";
export const ADMIN_TITLE = "Administrator";

// A member's title on what they sign: their credentials when an admin set
// them, else "DCW" for staff and "Administrator" for admins.
export function defaultSignerTitle(member: Pick<Doc<"members">, "credentials" | "role">): string {
  return member.credentials ?? (member.role === "admin" ? ADMIN_TITLE : STAFF_TITLE);
}

// The caller's signature, now. `title` is what the signing screen shows
// (blank → defaultSignerTitle); the name is the member's display name at
// this moment (cut to SIGNATURE_NAME_MAX). Mutations only: `at` is the
// server clock.
export async function makeSignature(
  ctx: MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> },
  input: { title?: string; method: SignatureMethod },
): Promise<Signature> {
  const typed = input.title?.trim() ?? "";
  if (typed.length > SIGNATURE_TITLE_MAX) {
    throw appError("VALIDATION", `Keep the title to ${SIGNATURE_TITLE_MAX} characters or fewer`, "title");
  }
  const name = (await nameOfMember(ctx, ctx.member))?.trim() ?? "";
  if (name === "") throw appError("VALIDATION", "Add your name to your profile before signing", "name");
  return {
    memberId: ctx.member._id,
    name: name.slice(0, SIGNATURE_NAME_MAX),
    title: typed === "" ? defaultSignerTitle(ctx.member).slice(0, SIGNATURE_TITLE_MAX) : typed,
    at: Date.now(),
    method: input.method,
  };
}
