// The shared settings layer (Steps 11 and 12; docs/step-12-phase0-domain-model.md
// §2, §21). A feature's settings are a preset (plain data in code, named
// key@version, never stored) plus one sparse, strictly validated overrides
// row per org, materialised explicitly at go-live. Every save bumps `rev`
// and writes a settingsRevisions row, so effective-dated keys can resolve
// "as of" a record's anchor instant.
//
// The pure helpers (resolveLayers, presetDiff, presetHash) carry no server
// imports' runtime, so the UI can show the same diff before a save.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { appError } from "./errors";

export type Preset<V> = { key: string; version: number; label: string; values: V };

// Item keys in keyed records and keyed lists.
export const ITEM_KEY = /^[a-z][a-z0-9_]{0,39}$/;

type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A sparse layer over V: objects patch by key (null removes a key), arrays
// append, scalars replace (null clears).
export type Overrides<V> = {
  [K in keyof V]?: V[K] extends readonly unknown[]
    ? V[K]
    : V[K] extends object
      ? Overrides<V[K]> | null
      : V[K] | null;
};

// The single merge: layers applied in order (preset values ← org overrides
// ← an optional home layer). Records are patched by key (a layer may add
// keys), arrays are appended (additions), scalars are replaced, null
// removes. The base is never mutated.
export function resolveLayers<V>(base: V, ...layers: (Overrides<V> | undefined)[]): V {
  let result: unknown = structuredClone(base);
  for (const layer of layers) if (layer !== undefined) result = merge(result, layer);
  return result as V;
}

function merge(base: unknown, layer: unknown): unknown {
  if (Array.isArray(layer)) return [...(Array.isArray(base) ? base : []), ...structuredClone(layer)];
  if (!isPlain(layer)) return structuredClone(layer);
  const out: Plain = isPlain(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(layer)) {
    if (value === undefined) continue;
    if (value === null) delete out[key];
    else out[key] = merge(out[key], value);
  }
  return out;
}

const keyedItems = (value: unknown): value is { key: string }[] =>
  Array.isArray(value) && value.every((item) => isPlain(item) && typeof item.key === "string");

// Changed leaf paths between two resolved values, sorted:
// "agencies.dwihn.orr.phone", "customAgencies[a_ab12cd34].name". A keyed
// list (items with `key`) is compared item by item. confirmDiffCount is
// presetDiff(...).length.
export function presetDiff(a: unknown, b: unknown, path = ""): string[] {
  if (isPlain(a) && isPlain(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.flatMap((key) => presetDiff(a[key], b[key], path === "" ? key : `${path}.${key}`));
  }
  if (keyedItems(a) && keyedItems(b) && (a.length > 0 || b.length > 0)) {
    const byKey = (items: { key: string }[]) => new Map(items.map((item) => [item.key, item]));
    const left = byKey(a);
    const right = byKey(b);
    const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
    return keys.flatMap((key) => presetDiff(left.get(key), right.get(key), `${path}[${key}]`));
  }
  return stableStringify(a) === stableStringify(b) ? [] : [path];
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isPlain(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return value === undefined ? "null" : JSON.stringify(value);
}

// A published key@version never changes: a test pins each one's hash
// (FNV-1a 32 over a key-sorted serialisation).
export function presetHash(preset: Preset<unknown>): string {
  const text = stableStringify(preset);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

// Path patterns ("agencies.*.hasOrr", "customAgencies[*].hasOrr"): * is
// one item key.
function patternMatcher(patterns: readonly string[]): (path: string) => boolean {
  const regexes = patterns.map(
    (pattern) =>
      new RegExp(
        `^${pattern
          .split("*")
          .map((part) => part.replace(/[.[\]]/g, (c) => `\\${c}`))
          .join("[a-z0-9_]+")}$`,
      ),
  );
  return (path) => regexes.some((regex) => regex.test(path));
}

const SEGMENT = /([^.[\]]+)|\[([^\]]+)\]/g;

function segments(path: string): { name?: string; key?: string }[] {
  return [...path.matchAll(SEGMENT)].map((m) => (m[1] !== undefined ? { name: m[1] } : { key: m[2] }));
}

function getAt(value: unknown, path: string): unknown {
  let node = value;
  for (const segment of segments(path)) {
    if (segment.name !== undefined) node = isPlain(node) ? node[segment.name] : undefined;
    else node = keyedItems(node) ? node.find((item) => item.key === segment.key) : undefined;
  }
  return node;
}

function setAt(value: unknown, path: string, leaf: unknown): void {
  const parts = segments(path);
  let node = value;
  for (const [i, segment] of parts.entries()) {
    const last = i === parts.length - 1;
    if (segment.name !== undefined) {
      if (!isPlain(node)) return;
      if (last) node[segment.name] = leaf;
      else node = node[segment.name];
    } else {
      if (!keyedItems(node)) return;
      const index = node.findIndex((item) => item.key === segment.key);
      if (index === -1) return;
      if (last) node[index] = leaf as { key: string };
      else node = node[index];
    }
  }
}

function leafPaths(value: unknown, path = ""): string[] {
  if (isPlain(value)) {
    return Object.keys(value).flatMap((key) => leafPaths(value[key], path === "" ? key : `${path}.${key}`));
  }
  if (keyedItems(value) && value.length > 0) {
    return value.flatMap((item) => leafPaths(item, `${path}[${item.key}]`));
  }
  return [path];
}

// The settings tables built on this layer. Steps 11 and 12 add theirs.
export type SettingsTable = "agencySettings";
export type SettingsFeatureName = Doc<"settingsRevisions">["feature"];

type SettingsRow = Doc<SettingsTable>;
type AdminCtx = MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

export type ResolvedSettings<V> = {
  values: V;
  // false before go-live: the default preset's current version, no row.
  materialized: boolean;
  presetKey: string;
  presetVersion: number;
  rev: number;
};

export const STALE_SETTINGS = "Settings changed. Review again.";

// One feature on the layer: its presets, its strict overrides shape, its
// validation (bounds, locked items, cross-field rules) and which leaf paths
// are effective-dated (§2.4). Returns the read and write operations its
// queries and mutations wrap.
export function defineSettingsFeature<V, O extends object>(def: {
  feature: SettingsFeatureName;
  table: SettingsTable;
  presets: readonly Preset<V>[];
  defaultKey: string;
  // Throws VALIDATION / CONFLICT; `previous` is the resolved value before.
  validate: (ctx: AdminCtx, next: { overrides: O; values: V; previous: V }) => Promise<void>;
  // Leaf path patterns resolved from the revision in force at `at`.
  effectiveDated: readonly string[];
  // String leaf paths that are enums (keys), so audit may record their
  // values; other strings never reach audit rows.
  auditEnumPaths: readonly string[];
}) {
  const isDated = patternMatcher(def.effectiveDated);
  const isEnum = patternMatcher(def.auditEnumPaths);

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

  async function readRow(ctx: QueryCtx, orgId: Id<"orgs">): Promise<SettingsRow | null> {
    return await ctx.db
      .query(def.table)
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .unique();
  }

  // The resolved settings now, or with `at` the effective-dated paths as of
  // that instant (the revision in force then). Queries pass `at` from the
  // record, never the clock.
  async function resolve(ctx: QueryCtx, orgId: Id<"orgs">, options: { at?: number } = {}): Promise<ResolvedSettings<V>> {
    const row = await readRow(ctx, orgId);
    if (row === null) {
      const preset = defaultPreset();
      return { values: structuredClone(preset.values), materialized: false, presetKey: preset.key, presetVersion: preset.version, rev: 0 };
    }
    const values = resolveRow(row);
    if (options.at !== undefined && def.effectiveDated.length > 0) {
      const revision = await ctx.db
        .query("settingsRevisions")
        .withIndex("by_orgId_and_feature_and_effectiveFrom", (q) =>
          q.eq("orgId", orgId).eq("feature", def.feature).lte("effectiveFrom", options.at!),
        )
        .order("desc")
        .first();
      if (revision !== null) {
        const dated = resolveRow(revision);
        for (const path of leafPaths(values).filter(isDated)) {
          const then = getAt(dated, path);
          if (then !== undefined) setAt(values, path, structuredClone(then));
        }
      }
    }
    return { values, materialized: true, presetKey: row.presetKey, presetVersion: row.presetVersion, rev: row.rev };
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

  async function commit(
    ctx: AdminCtx,
    row: SettingsRow | null,
    next: { presetKey: string; presetVersion: number; overrides: O },
    action: "materialize" | "save" | "applyPreset" | "resetToPreset",
    previous: V,
  ): Promise<void> {
    const values = resolveRow(next);
    const rev = (row?.rev ?? 0) + 1;
    const now = Date.now();
    const fields = {
      presetKey: next.presetKey,
      presetVersion: next.presetVersion,
      overrides: next.overrides as SettingsRow["overrides"],
      rev,
      effectiveFrom: now,
      updatedBy: ctx.member._id,
      updatedAt: now,
    };
    let rowId: Id<SettingsTable>;
    if (row === null) rowId = await ctx.db.insert(def.table, { orgId: ctx.orgId, ...fields });
    else {
      rowId = row._id;
      await ctx.db.replace(def.table, row._id, { orgId: ctx.orgId, ...fields });
    }
    await ctx.db.insert("settingsRevisions", {
      orgId: ctx.orgId,
      feature: def.feature,
      rev,
      effectiveFrom: now,
      presetKey: next.presetKey,
      presetVersion: next.presetVersion,
      overrides: next.overrides as Doc<"settingsRevisions">["overrides"],
      savedBy: ctx.member._id,
    });
    const changed = presetDiff(previous, values);
    const auditedValues = auditValues(changed, values);
    await writeAudit(ctx, {
      action: `${def.table}.${action}`,
      table: def.table,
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

  function checkCount(previous: V, next: V, confirmDiffCount: number): void {
    if (presetDiff(previous, next).length !== confirmDiffCount) throw appError("CONFLICT", STALE_SETTINGS);
  }

  async function current(ctx: AdminCtx) {
    const row = await readRow(ctx, ctx.orgId);
    const preset = row === null ? defaultPreset() : presetOf(row.presetKey, row.presetVersion);
    const previous = row === null ? structuredClone(preset.values) : resolveRow(row);
    return { row, preset, previous };
  }

  const emptyOverrides = {} as O;

  return {
    presets: def.presets,
    defaultPreset,
    latest,
    resolve,
    readRow,
    // Writes the row from the default preset's current version with no
    // overrides; a no-op when it exists (the go-live checklist, or an
    // admin's "Confirm settings").
    async materialize(ctx: AdminCtx): Promise<void> {
      const { row, preset, previous } = await current(ctx);
      if (row !== null) return;
      await commit(ctx, null, { presetKey: preset.key, presetVersion: preset.version, overrides: emptyOverrides }, "materialize", previous);
    },
    // Replaces the overrides (validated). Pins the current preset version
    // when there was no row yet.
    async save(ctx: AdminCtx, overrides: O, confirmDiffCount: number): Promise<void> {
      const { row, preset, previous } = await current(ctx);
      const next = { presetKey: preset.key, presetVersion: preset.version, overrides };
      const values = resolveRow(next);
      checkCount(previous, values, confirmDiffCount);
      await def.validate(ctx, { overrides, values, previous });
      await commit(ctx, row, next, "save", previous);
    },
    // Switches key@version and clears the overrides.
    async applyPreset(ctx: AdminCtx, presetKey: string, presetVersion: number, confirmDiffCount: number): Promise<void> {
      const { row, previous } = await current(ctx);
      const target = presetOf(presetKey, presetVersion);
      checkCount(previous, target.values, confirmDiffCount);
      await def.validate(ctx, { overrides: emptyOverrides, values: target.values, previous });
      await commit(ctx, row, { presetKey, presetVersion, overrides: emptyOverrides }, "applyPreset", previous);
    },
    // Clears the overrides, keeps key@version.
    async resetToPreset(ctx: AdminCtx, confirmDiffCount: number): Promise<void> {
      const { row, preset, previous } = await current(ctx);
      checkCount(previous, preset.values, confirmDiffCount);
      await def.validate(ctx, { overrides: emptyOverrides, values: preset.values, previous });
      await commit(ctx, row, { presetKey: preset.key, presetVersion: preset.version, overrides: emptyOverrides }, "resetToPreset", previous);
    },
  };
}

