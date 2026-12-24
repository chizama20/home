// Settings → Daily notes and Settings → Homes → Shifts for notes (Step 11a,
// docs/step-11-phase0-domain-model.md §5.1). Built on the shared settings
// layer (lib/settings.ts, lib/noteSettings.ts): save / applyPreset /
// resetToPreset take confirmDiffCount (a stale count is CONFLICT "Settings
// changed. Review again."), and the row is written only by an explicit
// materialize. Settings hold no PHI.
import { v } from "convex/values";
// internalMutation only for `materializeForOrg`, run by the go-live
// checklist (no caller identity; it checks the named admin itself).
// eslint-disable-next-line no-restricted-imports
import { internalMutation } from "./_generated/server";
import { adminMutation, adminQuery, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { addLocalDays, isLocalDate, localDateString } from "./lib/localTime";
import {
  type HomeVersion,
  layoutOn,
  MAX_LAYOUT_VERSIONS,
  nextLayoutChange,
  pruneVersions,
  sameHistory,
  validateShiftLayout,
} from "./lib/noteDay";
import {
  carriedLayouts,
  carryToday,
  checkOrgLayoutHistory,
  getNoteSettings,
  homeSettingsOf,
  noteFeature,
  orgToday,
  sparseOverrides,
} from "./lib/noteSettings";
import {
  noteOverridesValidator,
  noteValuesValidator,
  shiftLayoutValidator,
} from "./lib/noteValidators";
import { getActiveHome, getListableHome } from "./lib/residentAccess";
import { presetDiff, resolveLayers } from "./lib/settingsCore";

const v_ = noteValuesValidator.fields;

// The behaviour staff use (§5.1): no layouts history, no preset state.
const staffViewValidator = v.object({
  role: v.literal("staff"),
  signatureMode: v_.signatureMode,
  awayReasons: v.array(v.object({ key: v.string(), label: v.string() })),
  awaySetBy: v_.awaySetBy,
  clockMismatch: v_.clockMismatch,
  clockOutReminder: v.boolean(),
  staffSeeAuthorized: v.boolean(),
  staffReadDays: v.number(),
  staffBackdateDays: v.number(),
  lateEntry: v_.lateEntry,
  lateEntryHours: v_.lateEntryHours,
  staffEditWindow: v_.staffEditWindow,
  staffEditHours: v.number(),
});

const adminViewValidator = v.object({
  role: v.literal("admin"),
  // The resolved values. shiftLayouts: the preset's base version, then
  // the org's own.
  effective: noteValuesValidator,
  // The row's sparse overrides: what save replaces.
  overrides: noteOverridesValidator,
  // False until materialised (go-live, or the admin's "Use these settings").
  stored: v.boolean(),
  presetKey: v.string(),
  presetVersion: v.number(),
  presetLabel: v.string(),
  rev: v.number(),
  // A newer version of the row's preset, when one ships.
  presetUpdateAvailable: v.union(v.number(), v.null()),
  // Paths that differ from the preset ("2 changes").
  changedPaths: v.array(v.string()),
  presets: v.array(v.object({ key: v.string(), version: v.number(), label: v.string() })),
});

export const get = orgQuery({
  args: {},
  returns: v.union(staffViewValidator, adminViewValidator),
  handler: async (ctx) => {
    const resolved = await getNoteSettings(ctx);
    const values = resolved.values;
    if (ctx.member.role !== "admin") {
      return {
        role: "staff" as const,
        signatureMode: values.signatureMode,
        awayReasons: Object.entries(values.awayReasons).map(([key, reason]) => ({ key, label: reason.label })),
        awaySetBy: values.awaySetBy,
        clockMismatch: values.clockMismatch,
        clockOutReminder: values.clockOutReminder,
        staffSeeAuthorized: values.staffSeeAuthorized,
        staffReadDays: values.staffReadDays,
        staffBackdateDays: values.staffBackdateDays,
        lateEntry: values.lateEntry,
        lateEntryHours: values.lateEntryHours,
        staffEditWindow: values.staffEditWindow,
        staffEditHours: values.staffEditHours,
      };
    }
    const row = await noteFeature.readRow(ctx, ctx.orgId);
    const preset = noteFeature.presetOf(resolved.presetKey, resolved.presetVersion);
    const latest = noteFeature.latest(resolved.presetKey);
    return {
      role: "admin" as const,
      effective: values,
      overrides: row?.overrides ?? {},
      stored: resolved.materialized,
      presetKey: preset.key,
      presetVersion: preset.version,
      presetLabel: preset.label,
      rev: resolved.rev,
      presetUpdateAvailable: latest !== undefined && latest.version > preset.version ? latest.version : null,
      changedPaths: presetDiff(preset.values, values),
      presets: noteFeature.presets.map(({ key, version, label }) => ({ key, version, label })),
    };
  },
});

// An admin's "Use these settings": writes the row from the default preset's
// current version; a no-op when it exists.
export const materialize = adminMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await noteFeature.materialize(ctx);
    return null;
  },
});

// What each write was confirmed against: the rev the screen read and the
// presetDiff count it showed (presetPreview for a preset switch). Either
// stale → CONFLICT "Settings changed. Review again."
const confirmedArgs = { expectedRev: v.number(), confirmDiffCount: v.number() };

// Replaces the overrides (kept sparse). Org shift layouts: dates before
// today keep their layout; a change starts today or later. Refused until
// materialised.
export const save = adminMutation({
  args: { overrides: noteOverridesValidator, ...confirmedArgs },
  returns: v.null(),
  handler: async (ctx, args) => {
    await noteFeature.requireMaterialized(ctx);
    const current = await noteFeature.resolve(ctx, ctx.orgId);
    const preset = noteFeature.presetOf(current.presetKey, current.presetVersion);
    const overrides = sparseOverrides(args.overrides, preset.values);
    const next = resolveLayers(preset.values, overrides);
    checkOrgLayoutHistory(current.values.shiftLayouts, next.shiftLayouts, await orgToday(ctx, Date.now()));
    await noteFeature.save(ctx, overrides, { expectedRev: args.expectedRev, confirmDiffCount: args.confirmDiffCount });
    return null;
  },
});

// Switches preset and clears the overrides, keeping the filed shift
// layouts (the new preset's layout starts tomorrow). Refused until
// materialised; never materialises.
export const applyPreset = adminMutation({
  args: { presetKey: v.string(), presetVersion: v.number(), ...confirmedArgs },
  returns: v.null(),
  handler: async (ctx, args) => {
    await noteFeature.requireMaterialized(ctx);
    await noteFeature.applyPreset(ctx, args.presetKey, args.presetVersion, {
      expectedRev: args.expectedRev,
      confirmDiffCount: args.confirmDiffCount,
    });
    return null;
  },
});

export const resetToPreset = adminMutation({
  args: confirmedArgs,
  returns: v.null(),
  handler: async (ctx, args) => {
    await noteFeature.requireMaterialized(ctx);
    await noteFeature.resetToPreset(ctx, { expectedRev: args.expectedRev, confirmDiffCount: args.confirmDiffCount });
    return null;
  },
});

// The "Change preset" / "Reset to preset" confirm list: the paths that
// would change and the count to send. `now` comes from the client (queries
// don't read the clock); it decides which shift layouts count as filed.
export const presetPreview = adminQuery({
  args: { presetKey: v.string(), presetVersion: v.number(), now: v.number() },
  returns: v.object({ changedPaths: v.array(v.string()), confirmDiffCount: v.number(), expectedRev: v.number() }),
  handler: async (ctx, args) => {
    const current = await noteFeature.resolve(ctx, ctx.orgId);
    const target = noteFeature.presetOf(args.presetKey, args.presetVersion);
    const kept = carriedLayouts(current.values.shiftLayouts, target.values.shiftLayouts, carryToday(args.now));
    const next = kept === null ? target.values : resolveLayers(target.values, { shiftLayouts: kept });
    const changedPaths = presetDiff(current.values, next);
    return { changedPaths, confirmDiffCount: changedPaths.length, expectedRev: current.rev };
  },
});

// The go-live checklist: materialise an org's row, audited as the active
// admin it names. A no-op when the row exists.
export const materializeForOrg = internalMutation({
  args: { orgId: v.id("orgs"), byMemberId: v.id("members") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const member = await ctx.db.get("members", args.byMemberId);
    if (member === null || member.orgId !== args.orgId || member.role !== "admin" || member.status !== "active") {
      throw appError("FORBIDDEN", "Name an active admin of this organization");
    }
    await noteFeature.materialize({ ...ctx, orgId: args.orgId, member });
    return null;
  },
});

const resolvedLayoutValidator = v.object({
  layout: shiftLayoutValidator,
  // "home": the home's own; "org": the org's (inherited).
  source: v.union(v.literal("home"), v.literal("org")),
  effectiveFrom: v.string(),
});

// A home's shifts for notes on `date` (home-local, from the client) and
// the next change after it. Staff: active homes only.
export const homeShifts = orgQuery({
  args: { homeId: v.id("homes"), date: v.string() },
  returns: v.object({
    current: resolvedLayoutValidator,
    upcoming: v.union(resolvedLayoutValidator, v.null()),
    timezone: v.string(),
  }),
  handler: async (ctx, args) => {
    const home = await getListableHome(ctx, args.homeId);
    if (!isLocalDate(args.date)) throw appError("VALIDATION", "Enter a valid date", "date");
    const { values, homeLayouts } = await getNoteSettings(ctx, { homeId: home._id });
    return {
      current: layoutOn(values.shiftLayouts, homeLayouts, args.date),
      upcoming: nextLayoutChange(values.shiftLayouts, homeLayouts, args.date),
      timezone: home.timezone,
    };
  },
});

// A home's own layout, or "Use the org's shifts", from `effectiveFrom`
// (default tomorrow, never before today, home-local). Replaces an upcoming
// version on the same date; later upcoming versions stay.
export const saveHome = adminMutation({
  args: {
    homeId: v.id("homes"),
    layout: v.union(shiftLayoutValidator, v.literal("inherit")),
    effectiveFrom: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const home = await getActiveHome(ctx, args.homeId);
    const today = localDateString(Date.now(), home.timezone);
    const effectiveFrom = args.effectiveFrom ?? addLocalDays(today, 1);
    if (!isLocalDate(effectiveFrom)) throw appError("VALIDATION", "Enter a valid date", "effectiveFrom");
    if (effectiveFrom < today) throw appError("VALIDATION", "Start the change today or later", "effectiveFrom");
    if (args.layout !== "inherit") {
      const problem = validateShiftLayout(args.layout);
      if (problem !== null) throw appError("VALIDATION", problem, "shiftLayouts");
    }
    const version: HomeVersion =
      args.layout === "inherit"
        ? { effectiveFrom, inherit: true }
        : { effectiveFrom, noteDay: args.layout.noteDay, shifts: args.layout.shifts };
    const row = await homeSettingsOf(ctx, home._id);
    const before = row?.shiftLayouts ?? [];
    const after = pruneVersions([...before.filter((old) => old.effectiveFrom !== effectiveFrom), version], today);
    if (after.length > MAX_LAYOUT_VERSIONS) {
      throw appError("CONFLICT", "Too many shift changes. Remove an upcoming one first.", "shiftLayouts");
    }
    const { values } = await getNoteSettings(ctx);
    if (!sameHistory({ org: values.shiftLayouts, home: before }, { org: values.shiftLayouts, home: after }, today, today)) {
      throw appError("CONFLICT", "Past shifts can't change. Start the change today or later.", "shiftLayouts");
    }
    const now = Date.now();
    let rowId = row?._id;
    if (row === null) {
      rowId = await ctx.db.insert("noteHomeSettings", {
        orgId: ctx.orgId,
        homeId: home._id,
        shiftLayouts: after,
        updatedBy: ctx.member._id,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch("noteHomeSettings", row._id, { shiftLayouts: after, updatedBy: ctx.member._id, updatedAt: now });
    }
    await writeAudit(ctx, {
      action: "noteSettings.saveHome",
      table: "noteHomeSettings",
      docId: rowId!,
      after: {
        homeId: home._id,
        changed: ["shiftLayouts"],
        values:
          args.layout === "inherit"
            ? { inherit: true }
            : { inherit: false, noteDay: args.layout.noteDay, shiftCount: args.layout.shifts.length },
      },
    });
    return null;
  },
});
