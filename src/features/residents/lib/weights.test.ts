import { describe, expect, it } from "vitest";

import { poundsText, weightErrors, weightLine } from "./weights";

describe("weights", () => {
  it("checks the number and the date with the server's rules", () => {
    expect(weightErrors({ pounds: "182.44", measuredOn: "2026-12-03" }, "2026-01-05", "2026-12-15")).toEqual({
      errors: {},
      pounds: 182.4,
    });
    const bad = weightErrors({ pounds: "", measuredOn: "2026-12-16" }, "2026-01-05", "2026-12-15");
    expect(bad.pounds).toBeNull();
    expect(Object.keys(bad.errors)).toEqual(["pounds", "measuredOn"]);
    expect(weightErrors({ pounds: "20", measuredOn: "2025-12-31" }, "2026-01-05", "2026-12-15").errors).toEqual({
      pounds: "Enter a weight between 50 and 700 pounds",
      measuredOn: "The date is before they first moved in",
    });
  });

  it("reads weights", () => {
    expect(poundsText(182)).toBe("182 lb");
    expect(poundsText(182.4)).toBe("182.4 lb");
    expect(weightLine({ pounds: 150.5, measuredOn: "2026-12-03" })).toBe("150.5 lb · Dec 3, 2026");
  });
});
