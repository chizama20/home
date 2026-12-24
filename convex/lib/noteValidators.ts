// Convex validators for daily notes (Step 11a,
// docs/step-11-phase0-domain-model.md §2.3, §2.4, §4.1–4.3). The pure types
// live in lib/noteForms.ts and lib/noteDay.ts; the type checks at the bottom
// fail the build if these drift from them.
import { v, type Infer } from "convex/values";
import type { NoteColumn } from "./noteForms";
import type { ShiftLayout } from "./noteDay";

export const noteColumnValidator = v.union(v.literal("AM"), v.literal("PM"), v.literal("MN"));

export const noteDayValidator = v.union(v.literal("calendar"), v.literal("from_first_shift"));

export const shiftValidator = v.object({
  key: v.union(v.literal("s1"), v.literal("s2"), v.literal("s3"), v.literal("s4")),
  // 1–20 characters.
  label: v.string(),
  // Minutes after local midnight on a 15-minute step.
  startMin: v.number(),
  column: noteColumnValidator,
});

export const shiftLayoutValidator = v.object({
  noteDay: noteDayValidator,
  shifts: v.array(shiftValidator),
});

// An org layout version (noteSettings overrides, and the preset's base).
export const orgLayoutVersionValidator = v.object({
  // Home-local "YYYY-MM-DD".
  effectiveFrom: v.string(),
  noteDay: noteDayValidator,
  shifts: v.array(shiftValidator),
});

// A home layout version: its own layout, or "use the org's shifts" from a
// date.
export const homeLayoutVersionValidator = v.union(
  v.object({ effectiveFrom: v.string(), inherit: v.literal(true) }),
  v.object({ effectiveFrom: v.string(), noteDay: noteDayValidator, shifts: v.array(shiftValidator) }),
);

// A reference to a printed Note Form. Custom forms (Later) add a
// { source: "custom", formId } arm; widening a union needs no migration.
export const formRefValidator = v.object({
  source: v.literal("built_in"),
  key: v.string(),
  version: v.number(),
});

export const awayReasonValidator = v.object({ label: v.string(), printCode: v.string() });

const awayReasonPatchValidator = v.object({
  label: v.optional(v.string()),
  printCode: v.optional(v.string()),
});

const lateEntryHoursValidator = v.union(v.literal(12), v.literal(24), v.literal(48), v.literal(72));
const planNudgeDaysValidator = v.union(
  v.literal(0),
  v.literal(30),
  v.literal(35),
  v.literal(60),
  v.literal(90),
  v.literal(180),
);

// The resolved note settings (§2.3). planNudgeDays 0 = off.
export const noteValuesValidator = v.object({
  shiftLayouts: v.array(orgLayoutVersionValidator),
  unplannedResidents: v.union(v.literal("no_notes"), v.literal("generic_form")),
  // Whether the app's signature is the record (electronic) or a printed
  // day signed at the home is (paper). Not the Signature `method`.
  signatureMode: v.union(v.literal("electronic"), v.literal("paper")),
  lateEntry: v.union(v.literal("end_of_next_day"), v.literal("hours")),
  lateEntryHours: lateEntryHoursValidator,
  staffEditWindow: v.union(
    v.literal("until_review"),
    v.literal("same_note_day"),
    v.literal("hours"),
    v.literal("never"),
  ),
  staffEditHours: v.number(),
  staffReadDays: v.number(),
  staffBackdateDays: v.number(),
  awayReasons: v.record(v.string(), awayReasonValidator),
  awaySetBy: v.union(v.literal("anyone"), v.literal("admins")),
  planNudgeDays: planNudgeDaysValidator,
  clockOutReminder: v.boolean(),
  clockMismatch: v.union(v.literal("warn"), v.literal("off")),
  staffSeeAuthorized: v.boolean(),
  selfReview: v.union(v.literal("allowed"), v.literal("another_admin")),
});

const f = noteValuesValidator.fields;

// The sparse, strict overrides: every key optional, no v.any(). Scalars
// replace; awayReasons patch by key (null removes one); shiftLayouts are
// the org's own versions, appended after the preset's base version.
export const noteOverridesValidator = v.object({
  shiftLayouts: v.optional(v.array(orgLayoutVersionValidator)),
  unplannedResidents: v.optional(f.unplannedResidents),
  signatureMode: v.optional(f.signatureMode),
  lateEntry: v.optional(f.lateEntry),
  lateEntryHours: v.optional(lateEntryHoursValidator),
  staffEditWindow: v.optional(f.staffEditWindow),
  staffEditHours: v.optional(v.number()),
  staffReadDays: v.optional(v.number()),
  staffBackdateDays: v.optional(v.number()),
  awayReasons: v.optional(v.record(v.string(), v.union(awayReasonPatchValidator, v.null()))),
  awaySetBy: v.optional(f.awaySetBy),
  planNudgeDays: v.optional(planNudgeDaysValidator),
  clockOutReminder: v.optional(v.boolean()),
  clockMismatch: v.optional(f.clockMismatch),
  staffSeeAuthorized: v.optional(v.boolean()),
  selfReview: v.optional(f.selfReview),
});

export type NoteOverrides = Infer<typeof noteOverridesValidator>;
export type NoteValues = Infer<typeof noteValuesValidator>;
export type OrgLayoutVersion = Infer<typeof orgLayoutVersionValidator>;
export type HomeLayoutVersion = Infer<typeof homeLayoutVersionValidator>;
export type FormRef = Infer<typeof formRefValidator>;

// A service plan's pieces (§4.3).
export const planObjectiveValidator = v.object({
  code: v.string(),
  // 1–200 characters: the resident's own wording.
  description: v.string(),
  columns: v.array(noteColumnValidator),
  // 5–480: a hint for staff, never a prefill.
  typicalMinutes: v.optional(v.number()),
});

export const planAuthorizedValidator = v.object({ service: v.string(), minutesPerDay: v.number() });

export const planStatusValidator = v.union(v.literal("active"), v.literal("withdrawn"));

// servicePlans.create's "Save anyway" warnings (§5.2). Kinds only: never a
// resident id or name.
export const planWarningKindValidator = v.union(v.literal("payer_mismatch"), v.literal("not_specialized"));

export type PlanObjective = Infer<typeof planObjectiveValidator>;
export type PlanAuthorized = Infer<typeof planAuthorizedValidator>;

// Compile-time: the validators fit the pure types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const drift: [Same<Infer<typeof noteColumnValidator>, NoteColumn>, Same<Infer<typeof shiftLayoutValidator>, ShiftLayout>] = [
  true,
  true,
];
void drift;
