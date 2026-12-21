import { describe, expect, it } from "vitest";

import { parseWeekParam } from "./week-param";

describe("parseWeekParam", () => {
  it("accepts a real date", () => {
    expect(parseWeekParam("2026-12-23")).toBe("2026-12-23");
  });

  it("ignores a missing or malformed date", () => {
    expect(parseWeekParam(null)).toBeNull();
    expect(parseWeekParam(undefined)).toBeNull();
    expect(parseWeekParam("2026-02-30")).toBeNull();
    expect(parseWeekParam("next")).toBeNull();
  });

  it("ignores years outside 2000–2100", () => {
    expect(parseWeekParam("1999-12-31")).toBeNull();
    expect(parseWeekParam("2101-01-01")).toBeNull();
    expect(parseWeekParam("0001-01-01")).toBeNull();
    expect(parseWeekParam("2000-01-01")).toBe("2000-01-01");
    expect(parseWeekParam("2100-12-31")).toBe("2100-12-31");
  });
});
