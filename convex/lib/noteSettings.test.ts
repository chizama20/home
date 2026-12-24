// Note settings presets and their pure rules (Step 11a,
// docs/step-11-phase0-domain-model.md §2.3, §5.1): the defaults (hashes are
// pinned in presetPins.test.ts); overrides stay sparse; a preset switch keeps filed shift
// layouts and starts the new layout tomorrow.
import { describe, expect, test } from "vitest";
import { DEFAULT_SHIFT_LAYOUT, type OrgVersion, QUICK_LAYOUTS } from "./noteDay";
import { carriedLayouts, carryToday, NOTE_PRESETS, sparseOverrides } from "./noteSettings";

const dwihn = NOTE_PRESETS.find((p) => p.key === "mi_afc_dwihn")!.values;
const twelve = QUICK_LAYOUTS.find((q) => q.key === "two_12h")!.layout;
const base: OrgVersion = { effectiveFrom: "2000-01-01", ...DEFAULT_SHIFT_LAYOUT };

describe("NOTE_PRESETS", () => {
  test("the defaults Baba took (§2.3, §15)", () => {
    expect(dwihn).toMatchObject({
      unplannedResidents: "no_notes",
      signatureMode: "electronic",
      lateEntry: "end_of_next_day",
      staffEditWindow: "until_review",
      staffReadDays: 7,
      staffBackdateDays: 7,
      awaySetBy: "anyone",
      planNudgeDays: 35,
      clockOutReminder: true,
      clockMismatch: "warn",
      staffSeeAuthorized: false,
      selfReview: "allowed",
    });
    expect(dwihn.shiftLayouts).toEqual([base]);
    expect(Object.values(dwihn.awayReasons).map((r) => r.printCode)).toEqual(["H", "LOA", "LOA", "ED", "LOA"]);
    const generic = NOTE_PRESETS.find((p) => p.key === "generic_afc")!.values;
    expect(generic).toMatchObject({ unplannedResidents: "generic_form", lateEntry: "hours", lateEntryHours: 24 });
  });
});

describe("sparseOverrides", () => {
  test("drops values equal to the preset, keeps real changes, additions and removals", () => {
    expect(
      sparseOverrides(
        {
          staffReadDays: 7,
          clockMismatch: "off",
          shiftLayouts: [],
          awayReasons: {
            hospital: { label: "Hospital" },
            other: null,
            church: { label: "Church", printCode: "LOA" },
            leave: { printCode: "LOA" },
          },
        },
        dwihn,
      ),
    ).toEqual({ clockMismatch: "off", awayReasons: { other: null, church: { label: "Church", printCode: "LOA" } } });
  });
});

describe("carriedLayouts", () => {
  const today = "2026-07-01";
  test("nothing filed differs from the target → a clean switch", () => {
    expect(carriedLayouts([base], [base], today)).toBeNull();
  });

  test("a filed custom layout is kept and the target's starts tomorrow", () => {
    const custom: OrgVersion = { effectiveFrom: "2026-06-15", ...twelve };
    expect(carriedLayouts([base, custom], [base], today)).toEqual([base, custom, { effectiveFrom: "2026-07-02", ...DEFAULT_SHIFT_LAYOUT }]);
  });

  test("an upcoming change is dropped; history older than the window is pruned", () => {
    const old: OrgVersion = { effectiveFrom: "2026-01-01", ...twelve };
    const back: OrgVersion = { effectiveFrom: "2026-02-01", ...DEFAULT_SHIFT_LAYOUT };
    const upcoming: OrgVersion = { effectiveFrom: "2026-08-01", ...twelve };
    expect(carriedLayouts([base, old, back, upcoming], [base], today)).toBeNull();
    const recent: OrgVersion = { effectiveFrom: "2026-06-20", ...twelve };
    expect(carriedLayouts([base, old, back, recent], [base], today)?.map((v) => v.effectiveFrom)).toEqual([
      "2026-02-01",
      "2026-06-20",
      "2026-07-02",
    ]);
  });

  test("carryToday is the latest date anywhere", () => {
    // 2026-07-01 10:00 UTC is already Jul 2 at UTC+14.
    expect(carryToday(Date.parse("2026-07-01T10:00:00Z"))).toBe("2026-07-02");
  });
});
