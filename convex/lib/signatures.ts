// A signature snapshot on a signed record (shared by Steps 11 and 12;
// docs/step-12-phase0-domain-model.md §3.4). The name and title are stored
// as they were at signing, so a later rename never alters a signed record.
// `at` is server time (Date.now() in the mutation), never a client value.
import { v, type Infer } from "convex/values";

export const SIGNATURE_NAME_MAX = 80;
export const SIGNATURE_TITLE_MAX = 60;

export const signatureMethodValidator = v.union(v.literal("tap_confirm"), v.literal("typed_name"));

export const signatureValidator = v.object({
  memberId: v.id("members"),
  // ≤ SIGNATURE_NAME_MAX: the member's display name at signing.
  name: v.string(),
  // ≤ SIGNATURE_TITLE_MAX: members.credentials by default.
  title: v.string(),
  at: v.number(),
  // tap_confirm: "I confirm this is accurate" plus a tap; typed_name: the
  // signer typed their name.
  method: signatureMethodValidator,
});

export type Signature = Infer<typeof signatureValidator>;
