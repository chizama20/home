// The pure half of the shared settings layer (Steps 11 and 12;
// docs/step-12-phase0-domain-model.md §2, §21): presets, the layer merge,
// the diff that confirmDiffCount counts, the preset hash, and the path
// helpers behind effective dating. The UI imports this file to show the
// same diff before a save, so it has type-only imports (a test checks).
// The server half is lib/settings.ts.
import type { Doc } from "../_generated/dataModel";

export type Preset<V> = { key: string; version: number; label: string; values: V };

// Item keys in keyed records and keyed lists.
export const ITEM_KEY = /^[a-z][a-z0-9_]{0,39}$/;

// The features on the layer and each one's row table. Steps 11 and 12 add
// theirs (with a settingsRevisions feature literal).
export type SettingsFeatureName = Doc<"settingsRevisions">["feature"];
export const SETTINGS_TABLE = {
  agency: "agencySettings",
  note: "noteSettings",
} as const satisfies Record<SettingsFeatureName, string>;
export type SettingsTableOf<F extends SettingsFeatureName> = (typeof SETTINGS_TABLE)[F];

type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A sparse layer over V: objects patch by key (null removes a key), arrays
// append, scalars replace (null clears). Optional fields are matched on
// their defined type, so a patch of an optional object is a deep patch.
export type Overrides<V> = { [K in keyof V]?: OverrideOf<NonNullable<V[K]>> | null };
type OverrideOf<T> = T extends readonly unknown[] ? T : T extends object ? Overrides<T> : T;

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

// A published key@version never changes: lib/presetPins.test.ts pins each
// one's hash (FNV-1a 32 over a key-sorted serialisation).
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
export function patternMatcher(patterns: readonly string[]): (path: string) => boolean {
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

// The value at a leaf path, or undefined.
export function getAt(value: unknown, path: string): unknown {
  let node = value;
  for (const segment of segments(path)) {
    if (segment.name !== undefined) node = isPlain(node) ? node[segment.name] : undefined;
    else node = keyedItems(node) ? node.find((item) => item.key === segment.key) : undefined;
  }
  return node;
}

// The container holding a path's last segment, or undefined when a parent
// is missing.
function parentOf(value: unknown, parts: { name?: string; key?: string }[]): unknown {
  let node = value;
  for (const segment of parts.slice(0, -1)) {
    if (segment.name !== undefined) node = isPlain(node) ? node[segment.name] : undefined;
    else node = keyedItems(node) ? node.find((item) => item.key === segment.key) : undefined;
  }
  return node;
}

// Effective-dated paths end in a named field, so only that case writes.
function setAt(value: unknown, path: string, leaf: unknown): void {
  const parts = segments(path);
  const name = parts[parts.length - 1]?.name;
  const parent = parentOf(value, parts);
  if (name !== undefined && isPlain(parent)) parent[name] = leaf;
}

function deleteAt(value: unknown, path: string): void {
  const parts = segments(path);
  const name = parts[parts.length - 1]?.name;
  const parent = parentOf(value, parts);
  if (name !== undefined && isPlain(parent)) delete parent[name];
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

// Effective dating (§2.4): every dated path in either the current values or
// the revision in force at a record's instant takes that revision's value.
// Set then and since changed → the old value; set then and cleared since →
// put back; unset then and set since → removed. Paths whose item no longer
// exists are skipped. Mutates and returns `current`.
export function overlayDated<V>(current: V, dated: V, isDated: (path: string) => boolean): V {
  const paths = new Set([...leafPaths(current), ...leafPaths(dated)].filter(isDated));
  for (const path of paths) {
    const then = getAt(dated, path);
    if (then === undefined) deleteAt(current, path);
    else setAt(current, path, structuredClone(then));
  }
  return current;
}
