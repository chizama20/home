import { describe, expect, it } from "vitest";

import { isResidentView, residentViewUrl, RESIDENTS_SEARCH_PARAMS } from "./resident-view";

describe("the resident sheet in the URL", () => {
  it("opens and closes with ?view=resident, never an id", () => {
    expect(residentViewUrl("/acme/residents", "", true)).toBe("/acme/residents?view=resident");
    expect(residentViewUrl("/acme/residents", "?view=resident", false)).toBe("/acme/residents");
    expect(isResidentView(new URLSearchParams("view=resident"))).toBe(true);
    expect(isResidentView(new URLSearchParams(""))).toBe(false);
  });

  it("allows only the view param", () => {
    expect(RESIDENTS_SEARCH_PARAMS).toEqual(["view"]);
  });
});
