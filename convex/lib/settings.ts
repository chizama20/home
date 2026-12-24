// The shared settings layer, server half (Steps 11 and 12;
// docs/step-12-phase0-domain-model.md §2, §21). A feature's settings are a
// preset (plain data in code, named key@version, never stored) plus one
// sparse, strictly validated overrides row per org, materialised
// explicitly at go-live. Every save bumps `rev` and writes a
// settingsRevisions row, so effective-dated keys can resolve "as of" a
// record's anchor instant. The pure half (presets, merge, diff, hash) is
// lib/settingsCore.ts.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { appError } from "./errors";
import {
  getAt,
  type Overrides,
  overlayDated,
  patternMatcher,
  type Preset,
  presetDiff,
  resolveLayers,
  SETTINGS_TABLE,
  type SettingsFeatureName,
  type SettingsTableOf,
} from "./settingsCore";

type AdminCtx = MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> };
// Every row table on the layer; a feature reads only its own.
type SettingsTable = SettingsTableOf<SettingsFeatureName>;
type SettingsRow = Doc<SettingsTable>;

export type ResolvedSettings<V, O> = {
  values: V;
  // false before go-live: the default preset's current version, no row.
  materialized: boolean;
  presetKey: string;
  presetVersion: number;
  rev: number;
  // The row's sparse overrides ({} before go-live): what save replaces.
  overrides: O;
};

export const STALE_SETTINGS = "Settings changed. Review again.";
export const NOT_MATERIALIZED = "An admin must confirm these settings first";

// What a write was confirmed against: the row's rev the screen read (0
// before go-live) and the presetDiff count it showed. Either stale →
// CONFLICT STALE_SETTINGS.
export type Confirmed = { expectedRev: number; confirmDiffCount: number };

// One feature on the layer: its presets, its validation (bounds, locked
// items, cross-field rules), which leaf paths are effective-dated (§2.4),
// and an optional carry for applyPreset / resetToPreset (overrides kept
// across a preset switch, e.g. filed shift layouts). The row table comes
// from SETTINGS_TABLE; O must fit both that table's overrides validator
// and Overrides<V>.
export function defineSettingsFeature<
  V,
  F extends SettingsFeatureName,
  O extends Doc<SettingsTableOf<F>>["overrides"] & Overrides<V>,
>(def: {
  feature: F;
  presets: readonly Preset<V>[];
  defaultKey: string;
  // Throws VALIDATION / CONFLICT; `previous` is the resolved value before.
  // Runs before the confirmDiffCount check, so VALIDATION wins over a
  // stale count.
  validate: (ctx: AdminCtx, next: { overrides: O; values: V; previous: V }) => Promise<void>;
  // Leaf path patterns resolved from the revision in force at `at`.
  effectiveDated: readonly string[];
  // String leaf paths that are enums (keys), so audit may record their
  // values; other strings never reach audit rows.
  auditEnumPaths: readonly string[];
  // Overrides to keep when the preset changes (applyPreset,
  // resetToPreset); applied before the count check, in the same commit.
  carry?: (previous: { values: V; overrides: O }, target: Preset<V>) => Partial<O>;
}) {
  const table: SettingsTable = SETTINGS_TABLE[def.feature];
  const isDated = patternMatcher(def.effectiveDated);
  const isEnum = patternMatcher(def.auditEnumPaths);
  const emptyOverrides = {} as O;

  const latest = (key: string): Preset<V> | undefined =>
    def.presets.filter((preset) => preset.key === key).sort((a, b) => b.version - a.version)[0];

  function presetOf(key: string, version: number): Preset<V> {
    const preset = def.presets.find((p) => p.key === key && p.version === version);
    if (preset === undefined) throw appError("VALIDATION", "That preset doesn't exist");
    return preset;
  }

  const defaultPreset = (): Preset<V> => {
    const preset = latest(def.defaultKey);
    if (preset === undefined) throw new Error(`No preset ${def.defaultKey}`);
    return preset;
  };

  const resolveRow = (row: { presetKey: string; presetVersion: number; overrides: unknown }): V =>
    resolveLayers(presetOf(row.presetKey, row.presetVersion).values, row.overrides as Overrides<V>);

  // The feature's row (one per org), or null before go-live. Its table's
  // schema validated the overrides on write, so they are O.
  async function readRow(ctx: QueryCtx, orgId: Id<"orgs">): Promise<(Omit<SettingsRow, "overrides"> & { overrides: O }) | null> {
    const row = await ctx.db
      .query(table)
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .unique();
    return row as (Omit<SettingsRow, "overrides"> & { overrides: O }) | null;
  }

  // The resolved settings now, or with `at` the effective-dated paths as of
  // that instant: the revision in force then, or the oldest revision when
  // `at` is before the first save. Queries pass `at` from the record,
  // never the clock.
  async function resolve(
    ctx: QueryCtx,
    orgId: Id<"orgs">,
    options: { at?: number } = {},
  ): Promise<ResolvedSettings<V, O>> {
    const row = await readRow(ctx, orgId);
    if (row === null) {
      const preset = defaultPreset();
      return {
        values: structuredClone(preset.values),
        materialized: false,
        presetKey: preset.key,
        presetVersion: preset.version,
        rev: 0,
        overrides: emptyOverrides,
      };
    }
    const values = resolveRow(row);
    const at = options.at;
    if (at !== undefined && def.effectiveDated.length > 0) {
      const inForce = await ctx.db
        .query("settingsRevisions")
        .withIndex("by_orgId_and_feature_and_effectiveFrom", (q) =>
          q.eq("orgId", orgId).eq("feature", def.feature).lte("effectiveFrom", at),
        )
        .order("desc")
        .first();
      const revision =
        inForce ??
        (await ctx.db
          .query("settingsRevisions")
          .withIndex("by_orgId_and_feature_and_effectiveFrom", (q) => q.eq("orgId", orgId).eq("feature", def.feature))
          .first());
      if (revision !== null) overlayDated(values, resolveRow(revision), isDated);
    }
    return {
      values,
      materialized: true,
      presetKey: row.presetKey,
      presetVersion: row.presetVersion,
      rev: row.rev,
      overrides: row.overrides,
    };
  }

  // Audit per §2.2: changed paths always; values only for booleans,
  // numbers and enum strings; never other strings.
  function auditValues(changed: string[], after: V): Record<string, boolean | number | string> | undefined {
    const values: Record<string, boolean | number | string> = {};
    for (const path of changed) {
      const value = getAt(after, path);
      if (typeof value === "boolean" || typeof value === "number" || (typeof value === "string" && isEnum(path))) {
        values[path] = value;
      }
    }
    return Object.keys(values).length === 0 ? undefined : values;
  }

  // The row as the caller confirmed it: the expected rev must match.
  async function current(ctx: AdminCtx, expectedRev: number | null) {
    const row = await readRow(ctx, ctx.orgId);
    if (expectedRev !== null && (row?.rev ?? 0) !== expectedRev) throw appError("CONFLICT", STALE_SETTINGS);
    const preset = row === null ? defaultPreset() : presetOf(row.presetKey, row.presetVersion);
    const previous = row === null ? structuredClone(preset.values) : resolveRow(row);
    const overrides = row === null ? emptyOverrides : row.overrides;
    return { row, preset, previous, overrides };
  }

  // Validates, checks the count, then writes the row, one revision and one
  // audit row.
  async function commit(
    ctx: AdminCtx,
    state: Awaited<ReturnType<typeof current>>,
    next: { presetKey: string; presetVersion: number; overrides: O },
    action: "materialize" | "save" | "applyPreset" | "resetToPreset",
    confirmDiffCount: number | null,
  ): Promise<void> {
    const { row, previous } = state;
    const values = resolveRow(next);
    await def.validate(ctx, { overrides: next.overrides, values, previous });
    const changed = presetDiff(previous, values);
    if (confirmDiffCount !== null && changed.length !== confirmDiffCount) throw appError("CONFLICT", STALE_SETTINGS);
    const rev = (row?.rev ?? 0) + 1;
    const now = Date.now();
    const fields = {
      orgId: ctx.orgId,
      presetKey: next.presetKey,
      presetVersion: next.presetVersion,
      overrides: next.overrides,
      rev,
      effectiveFrom: now,
      updatedBy: ctx.member._id,
      updatedAt: now,
    };
    let rowId: Id<SettingsTable>;
    if (row === null) rowId = await ctx.db.insert(table, fields as never);
    else {
      rowId = row._id;
      await ctx.db.replace(table, row._id, fields as never);
    }
    await ctx.db.insert("settingsRevisions", {
      orgId: ctx.orgId,
      feature: def.feature,
      rev,
      effectiveFrom: now,
      presetKey: next.presetKey,
      presetVersion: next.presetVersion,
      overrides: next.overrides,
      savedBy: ctx.member._id,
    });
    const auditedValues = auditValues(changed, values);
    await writeAudit(ctx, {
      action: `${table}.${action}`,
      table,
      docId: rowId,
      after: {
        feature: def.feature,
        presetKey: next.presetKey,
        presetVersion: next.presetVersion,
        rev,
        changed,
        ...(auditedValues === undefined ? {} : { values: auditedValues }),
      },
    });
  }

  // The carried overrides for a preset switch.
  const carried = (state: Awaited<ReturnType<typeof current>>, target: Preset<V>): O =>
    (def.carry?.({ values: state.previous, overrides: state.overrides }, target) ?? emptyOverrides) as O;

  return {
    presets: def.presets,
    defaultPreset,
    latest,
    presetOf,
    resolve,
    readRow,
    // Filing and other legal actions refuse until go-live confirmed the row.
    async requireMaterialized(ctx: QueryCtx & { orgId: Id<"orgs"> }): Promise<void> {
      if ((await readRow(ctx, ctx.orgId)) === null) throw appError("CONFLICT", NOT_MATERIALIZED);
    },
    // Writes the row from the default preset's current version with no
    // overrides; a no-op when it exists (the go-live checklist, or an
    // admin's "Confirm settings").
    async materialize(ctx: AdminCtx): Promise<void> {
      const state = await current(ctx, null);
      if (state.row !== null) return;
      const { preset } = state;
      await commit(ctx, state, { presetKey: preset.key, presetVersion: preset.version, overrides: emptyOverrides }, "materialize", null);
    },
    // Replaces the overrides (validated). Pins the current preset version
    // when there was no row yet. Nothing changes once the row exists → no
    // write.
    async save(ctx: AdminCtx, overrides: O, confirmed: Confirmed): Promise<void> {
      const state = await current(ctx, confirmed.expectedRev);
      const next = { presetKey: state.preset.key, presetVersion: state.preset.version, overrides };
      if (state.row !== null && confirmed.confirmDiffCount === 0 && presetDiff(state.previous, resolveRow(next)).length === 0) {
        return;
      }
      await commit(ctx, state, next, "save", confirmed.confirmDiffCount);
    },
    // Switches key@version; the overrides become the carry (or none).
    async applyPreset(ctx: AdminCtx, presetKey: string, presetVersion: number, confirmed: Confirmed): Promise<void> {
      const target = presetOf(presetKey, presetVersion);
      const state = await current(ctx, confirmed.expectedRev);
      await commit(ctx, state, { presetKey, presetVersion, overrides: carried(state, target) }, "applyPreset", confirmed.confirmDiffCount);
    },
    // Keeps key@version; the overrides become the carry (or none).
    async resetToPreset(ctx: AdminCtx, confirmed: Confirmed): Promise<void> {
      const state = await current(ctx, confirmed.expectedRev);
      const { preset } = state;
      await commit(
        ctx,
        state,
        { presetKey: preset.key, presetVersion: preset.version, overrides: carried(state, preset) },
        "resetToPreset",
        confirmed.confirmDiffCount,
      );
    },
  };
}
