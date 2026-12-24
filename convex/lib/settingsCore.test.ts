/// <reference types="vite/client" />
import { describe, expect, test } from "vitest";
import { type Overrides, overlayDated, patternMatcher, presetDiff, presetHash, resolveLayers } from "./settingsCore";

type V = {
  rules: Record<string, { label: string; on: boolean; hours?: number }>;
  extras: { key: string; label: string; form?: string }[];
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
});

describe("overlayDated (effective dating)", () => {
  const dated = patternMatcher(["rules.*.hours", "extras[*].form"]);

  test("changed since → the old value; live paths keep the current value", () => {
    const now = resolveLayers(BASE, { rules: { orr: { hours: 48, label: "New" } }, window: 7 });
    expect(overlayDated(now, structuredClone(BASE), dated)).toEqual({
      ...BASE,
      rules: { ...BASE.rules, orr: { label: "New", on: true, hours: 24 } },
      window: 7,
    });
  });

  test("cleared after `at` → put back; added after `at` → removed", () => {
    const then: V = { ...structuredClone(BASE), extras: [{ key: "c_one", label: "One", form: "f@1" }] };
    const now: V = {
      ...structuredClone(BASE),
      rules: { orr: { label: "ORR", on: true }, aps: { label: "APS", on: true, hours: 4 } },
      extras: [{ key: "c_one", label: "One" }],
    };
    expect(overlayDated(now, then, dated)).toEqual({
      ...BASE,
      rules: { orr: { label: "ORR", on: true, hours: 24 }, aps: { label: "APS", on: true } },
      extras: [{ key: "c_one", label: "One", form: "f@1" }],
    });
  });

  test("an item that no longer exists is skipped", () => {
    const then: V = { ...structuredClone(BASE), extras: [{ key: "c_gone", label: "Gone", form: "f@1" }] };
    const now = structuredClone(BASE);
    expect(overlayDated(now, then, dated).extras).toEqual(BASE.extras);
  });
});

// The UI imports settingsCore: it must not pull server code into the bundle.
test("settingsCore has type-only imports", async () => {
  const source = (await import("./settingsCore.ts?raw")).default as string;
  const imports = source.split("\n").filter((line) => /^import\s/.test(line));
  expect(imports.length).toBeGreaterThan(0);
  for (const line of imports) expect(line).toMatch(/^import type /);
});
