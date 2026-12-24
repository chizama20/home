import { describe, expect, it } from "vitest";

import { shortName } from "./names";

describe("shortName", () => {
  it("gives the first name and last initial", () => {
    expect(shortName("Jane Doe")).toBe("Jane D.");
    expect(shortName("Mary Ann van Dyke")).toBe("Mary D.");
    expect(shortName("  Jane  ")).toBe("Jane");
    expect(shortName(null)).toBe("you");
    expect(shortName(" ")).toBe("you");
  });
});
