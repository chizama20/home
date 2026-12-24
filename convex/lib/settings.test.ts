import { describe, expect, test } from "vitest";
import { AGENCY_PRESETS, MI_AGENCIES_V1 } from "./agencyPresets";
import { type Overrides, presetDiff, presetHash, resolveLayers } from "./settings";

type V = {
  rules: Record<string, { label: string; on: boolean; hours?: number }>;
  extras: { key: string; label: string }[];
  window: number;
};

const BASE: V = {
  rules: { orr: { label: "ORR", on: true, hours: 24 }, aps: { label: "APS", on: true } },
  extras: [{ key: "c_one", label: "One" }],
  window: 30,
};

describe("resolveLayers", () => {
  test("records patch by key, arrays append, scalars replace, null removes; the base is untouched", () => {
    const org: Overrides<V> = {
      rules: { orr: { label: "Rights office", hours: null }, aps: { on: false } },
      extras: [{ key: "c_two", label: "Two" }],
      window: 14,
    };
    const home: Overrides<V> = { window: 7 };
    expect(resolveLayers(BASE, org, home)).toEqual({
      rules: { orr: { label: "Rights office", on: true }, aps: { label: "APS", on: false } },
      extras: [
        { key: "c_one", label: "One" },
        { key: "c_two", label: "Two" },
      ],
      window: 7,
    });
    expect(BASE.rules.orr).toEqual({ label: "ORR", on: true, hours: 24 });
    expect(resolveLayers(BASE)).toEqual(BASE);
  });
});

describe("presetDiff", () => {
  test("changed leaf paths, keyed lists by item key, sorted", () => {
    const next = resolveLayers(BASE, {
      rules: { orr: { hours: 48 } },
      extras: [{ key: "c_two", label: "Two" }],
    });
    expect(presetDiff(BASE, next)).toEqual(["extras[c_two]", "rules.orr.hours"]);
    expect(presetDiff(BASE, structuredClone(BASE))).toEqual([]);
    expect(presetDiff(BASE, { ...BASE, window: 31 })).toEqual(["window"]);
  });
});

describe("presetHash", () => {
  test("ignores key order, sees any value change", () => {
    const a = { key: "k", version: 1, label: "L", values: { x: 1, y: [1, 2] } };
    const b = { values: { y: [1, 2], x: 1 }, label: "L", version: 1, key: "k" };
    expect(presetHash(a)).toBe(presetHash(b));
    expect(presetHash({ ...a, values: { x: 2, y: [1, 2] } })).not.toBe(presetHash(a));
  });

  // A published key@version never changes: ship a fix as a new version.
  test("published presets are pinned", () => {
    expect(AGENCY_PRESETS.map((p) => `${p.key}@${p.version}`)).toEqual(["mi_agencies@1"]);
    expect(presetHash(MI_AGENCIES_V1)).toBe("188fe1f4");
  });
});
