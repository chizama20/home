// What daily notes need from the resident lifecycle (Step 11,
// docs/step-11-phase0-domain-model.md §4.6, §6.3). convex/residents.ts calls
// these; this module imports nothing from dailyNotes.ts (or any notes
// function file), so residents.ts never depends on the notes API.
//
// 11a checks the tables that exist: a plan version is `used` once a note
// binds it (usedAt, set by 11b's first save). 11b extends both guards with
// noteEntries (a current entry) and adds onResidentMoved here.
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";
import { MAX_PLAN_VERSIONS } from "./planRules";

// Entered in error is refused while notes exist (§4.6, S7): unlike Step 12,
// which voids its reports, a signed note of care must survive a mistaken
// record until someone voids its entries with reasons. Unused plans don't
// block.
export async function assertNoNotesForEnteredInError(ctx: QueryCtx, residentId: Id<"residents">): Promise<void> {
  const used = await ctx.db
    .query("servicePlans")
    .withIndex("by_residentId_and_usedAt", (q) => q.eq("residentId", residentId).gt("usedAt", 0))
    .first();
  if (used !== null) throw appError("CONFLICT", "This resident has daily notes. Move them out instead.");
}

// moveOut can't be back-dated past notes (§4.6). A used plan version that
// starts after `dischargedOn` proves a note exists after it (a note binds
// the version in force on its date).
export async function assertNoNotesAfter(ctx: QueryCtx, residentId: Id<"residents">, dischargedOn: string): Promise<void> {
  const later = await ctx.db
    .query("servicePlans")
    .withIndex("by_residentId_and_status_and_effectiveFrom", (q) =>
      q.eq("residentId", residentId).eq("status", "active").gt("effectiveFrom", dischargedOn),
    )
    .take(MAX_PLAN_VERSIONS);
  if (later.some((plan) => plan.usedAt !== undefined)) {
    throw appError("CONFLICT", "Notes were written after that date. Void them first or pick a later date.", "dischargedOn");
  }
}
