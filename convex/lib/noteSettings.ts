// Daily notes settings on the shared settings layer (Step 11a,
// docs/step-11-phase0-domain-model.md §2.1–2.4, §3.3; the layer's contract
// is docs/step-12-phase0-domain-model.md §2, which wins on shared names).
//
// - Presets are code data, key@version, pinned by a hash test.
// - One noteSettings row per org: { presetKey, presetVersion, overrides }.
//   No row = the current version of mi_afc_dwihn, live. The row is written
//   only by an explicit materialize (an admin's "Use these settings", or
//   the go-live checklist), never as a side effect; servicePlans.create,
//   save, applyPreset and resetToPreset refuse until it exists, so no note
//   can exist under an unpinned preset.
// - Everything is live except the shift layouts, which file records: they
//   are effective-dated versions with home-local `effectiveFrom` dates,
//   appended after the preset's base version (resolveLayers appends
//   arrays). Filed history (the last LAYOUT_HISTORY_DAYS) is never
//   rewritten.
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";
import { addLocalDays, isLocalDate, localDateString } from "./localTime";
import {
  BASE_EFFECTIVE_FROM,
  DEFAULT_SHIFT_LAYOUT,
  type HomeVersion,
  layoutOn,
  MAX_LAYOUT_VERSIONS,
  type OrgVersion,
  pruneVersions,
  sameHistory,
  sameLayout,
  validateShiftLayout,
} from "./noteDay";
import type { NoteOverrides, NoteValues } from "./noteValidators";
import { defineSettingsFeature } from "./settings";
import { ITEM_KEY, type Preset, presetDiff, resolveLayers } from "./settingsCore";

export const DEFAULT_PRESET_KEY = "mi_afc_dwihn";
export const AWAY_REASONS_MAX = 10;
export const AWAY_LABEL_MAX = 40;
const PRINT_CODE = /^[A-Z0-9]{1,8}$/;

const MI_AFC_DWIHN_V1: Preset<NoteValues> = {
  key: "mi_afc_dwihn",
  version: 1,
  label: "Michigan AFC · DWIHN licensed",
  values: {
    shiftLayouts: [{ effectiveFrom: BASE_EFFECTIVE_FROM, ...DEFAULT_SHIFT_LAYOUT }],
    unplannedResidents: "no_notes",
    signatureMode: "electronic",
    lateEntry: "end_of_next_day",
    lateEntryHours: 24,
    staffEditWindow: "until_review",
    staffEditHours: 24,
    staffReadDays: 7,
    staffBackdateDays: 7,
    awayReasons: {
      hospital: { label: "Hospital", printCode: "H" },
      leave: { label: "Leave of absence", printCode: "LOA" },
      home_visit: { label: "Home visit", printCode: "LOA" },
      day_program: { label: "Day program", printCode: "ED" },
      other: { label: "Other", printCode: "LOA" },
    },
    awaySetBy: "anyone",
    planNudgeDays: 35,
    clockOutReminder: true,
    clockMismatch: "warn",
    staffSeeAuthorized: false,
    selfReview: "allowed",
  },
};

// Differs in: residents without a CMHSP get the generic form; late after
// 24 hours. (Review is optional on the generic form itself.)
const GENERIC_AFC_V1: Preset<NoteValues> = {
  key: "generic_afc",
  version: 1,
  label: "Generic AFC daily note",
  values: { ...MI_AFC_DWIHN_V1.values, unplannedResidents: "generic_form", lateEntry: "hours", lateEntryHours: 24 },
};

export const NOTE_PRESETS: readonly Preset<NoteValues>[] = [MI_AFC_DWIHN_V1, GENERIC_AFC_V1];

const intIn = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

export const noteFeature = defineSettingsFeature<NoteValues, "note", NoteOverrides>({
  feature: "note",
  presets: NOTE_PRESETS,
  defaultKey: DEFAULT_PRESET_KEY,
  // Shift layouts are dated by their own effectiveFrom versions; every
  // other key is live.
  effectiveDated: [],
  // applyPreset / resetToPreset keep the filed shift layouts (§5.1). The
  // hook has no ctx, so "today" is the latest date anywhere (carryToday).
  carry: ({ values }, target) => {
    const kept = carriedLayouts(values.shiftLayouts, target.values.shiftLayouts, carryToday(Date.now()));
    return kept === null ? {} : { shiftLayouts: kept };
  },
  auditEnumPaths: ["unplannedResidents", "signatureMode", "lateEntry", "staffEditWindow", "awaySetBy", "clockMismatch", "selfReview"],
  validate: async (_ctx, { overrides, values }) => {
    const own = overrides.shiftLayouts ?? [];
    if (own.length > MAX_LAYOUT_VERSIONS) throw appError("CONFLICT", "Too many shift changes. Remove an upcoming one first.", "shiftLayouts");
    const dates = new Set<string>();
    for (const version of own) {
      if (!isLocalDate(version.effectiveFrom) || dates.has(version.effectiveFrom)) {
        throw appError("VALIDATION", "Pick a different start date", "shiftLayouts");
      }
      dates.add(version.effectiveFrom);
      const problem = validateShiftLayout(version);
      if (problem !== null) throw appError("VALIDATION", problem, "shiftLayouts");
    }
    if (!intIn(values.staffReadDays, 0, 31)) throw appError("VALIDATION", "Pick 0 to 31 days", "staffReadDays");
    if (!intIn(values.staffBackdateDays, 0, 31)) throw appError("VALIDATION", "Pick 0 to 31 days", "staffBackdateDays");
    if (!intIn(values.staffEditHours, 1, 72)) throw appError("VALIDATION", "Pick 1 to 72 hours", "staffEditHours");
    const reasons = Object.entries(values.awayReasons);
    if (reasons.length < 1 || reasons.length > AWAY_REASONS_MAX) {
      throw appError("VALIDATION", `Keep 1 to ${AWAY_REASONS_MAX} away reasons`, "awayReasons");
    }
    for (const [key, reason] of reasons) {
      const label = typeof reason.label === "string" ? reason.label : "";
      if (!ITEM_KEY.test(key) || label.trim() === "" || label.trim() !== label || label.length > AWAY_LABEL_MAX) {
        throw appError("VALIDATION", `Name each reason in ${AWAY_LABEL_MAX} characters or fewer`, "awayReasons");
      }
      if (typeof reason.printCode !== "string" || !PRINT_CODE.test(reason.printCode)) {
        throw appError("VALIDATION", "Use a print code of up to 8 capital letters or digits", "awayReasons");
      }
    }
  },
});

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

export async function homeSettingsOf(ctx: OrgCtx, homeId: Id<"homes">): Promise<Doc<"noteHomeSettings"> | null> {
  const row = await ctx.db
    .query("noteHomeSettings")
    .withIndex("by_homeId", (q) => q.eq("homeId", homeId))
    .unique();
  return row !== null && row.orgId === ctx.orgId ? row : null;
}

// The one resolver (§3.3): the org's resolved values (shiftLayouts = the
// preset's base version plus the org's own), and with `homeId` that home's
// layout versions. Pass the home through getOwned first.
export async function getNoteSettings(
  ctx: OrgCtx,
  options: { homeId?: Id<"homes"> } = {},
): Promise<{
  values: NoteValues;
  materialized: boolean;
  presetKey: string;
  presetVersion: number;
  rev: number;
  homeLayouts: HomeVersion[];
}> {
  const resolved = await noteFeature.resolve(ctx, ctx.orgId);
  const home = options.homeId === undefined ? null : await homeSettingsOf(ctx, options.homeId);
  return { ...resolved, homeLayouts: home?.shiftLayouts ?? [] };
}


// "Today" for a preset switch's carry: the latest local date anywhere
// (UTC+14), so every layout filed at any home is kept. The new preset's
// layout then starts the day after that date.
export const carryToday = (now: number): string => localDateString(now, "Pacific/Kiritimati");

// The latest local date at any of the org's active homes: org-wide layout
// changes count as "past" once any home has reached a date. With no active
// home, the latest date anywhere (UTC+14).
export async function orgToday(ctx: OrgCtx, now: number): Promise<string> {
  const homes = await ctx.db
    .query("homes")
    .withIndex("by_orgId_and_archivedAt", (q) => q.eq("orgId", ctx.orgId).eq("archivedAt", undefined))
    .take(100);
  const dates = homes.map((home) => localDateString(now, home.timezone));
  return dates.length === 0 ? carryToday(now) : dates.sort().at(-1)!;
}

// Keeps the overrides sparse (§5.1): a scalar or away reason equal to the
// preset's is dropped, as is an empty list or record.
export function sparseOverrides(overrides: NoteOverrides, preset: NoteValues): NoteOverrides {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(overrides) as [keyof NoteOverrides, unknown][]) {
    if (value === undefined) continue;
    if (key === "shiftLayouts") {
      if ((value as OrgVersion[]).length > 0) out[key] = value;
    } else if (key === "awayReasons") {
      const kept: Record<string, unknown> = {};
      for (const [reasonKey, patch] of Object.entries(value as NonNullable<NoteOverrides["awayReasons"]>)) {
        const base = preset.awayReasons[reasonKey];
        if (patch === null ? base !== undefined : presetDiff(resolveLayers(base ?? {}, patch), base).length > 0) {
          kept[reasonKey] = patch;
        }
      }
      if (Object.keys(kept).length > 0) out[key] = kept;
    } else if (value !== preset[key]) {
      out[key] = value;
    }
  }
  return out as NoteOverrides;
}

// Refuses an org layout change that would rewrite filed history: every
// date before today must keep its layout (§2.4).
export function checkOrgLayoutHistory(before: readonly OrgVersion[], after: readonly OrgVersion[], today: string): void {
  if (!sameHistory({ org: before, home: [] }, { org: after, home: [] }, today, today)) {
    throw appError("CONFLICT", "Past shifts can't change. Start the change today or later.", "shiftLayouts");
  }
}

// What applyPreset / resetToPreset keep (§5.1): the layouts filed up to
// today stay, and the target's layout starts tomorrow. Null when the
// target's own layout already matches every filed date (a clean reset).
export function carriedLayouts(previous: readonly OrgVersion[], target: readonly OrgVersion[], today: string): OrgVersion[] | null {
  const targetLayout = layoutOn(target, [], today).layout;
  const filed = pruneVersions(
    previous.filter((version) => version.effectiveFrom <= today),
    today,
  );
  if (filed.every((version) => sameLayout(version, targetLayout))) return null;
  const todays = layoutOn(previous, [], today).layout;
  return sameLayout(todays, targetLayout)
    ? filed
    : [...filed, { effectiveFrom: addLocalDays(today, 1), ...targetLayout }];
}
