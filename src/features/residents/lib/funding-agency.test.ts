import { describe, expect, it } from "vitest";

import { MI_AGENCIES_V1 } from "../../../../convex/lib/agencyPresets";
import { agencyChoices, defaultChoiceLabel, fundingAgencyText, NO_AGENCY } from "./funding-agency";

const agencies = [MI_AGENCIES_V1.values.agencies.dwihn, { ...MI_AGENCIES_V1.values.agencies.ochn, hidden: true }];

describe("funding agency copy", () => {
  it("names the default, an agency, and none", () => {
    expect(defaultChoiceLabel(agencies, "dwihn")).toBe("Org default (DWIHN)");
    expect(fundingAgencyText(agencies, "dwihn", null)).toBe("DWIHN (org default)");
    expect(fundingAgencyText(agencies, "dwihn", "ochn")).toBe("OCHN");
    expect(fundingAgencyText(agencies, "dwihn", NO_AGENCY)).toBe("None");
  });

  it("offers a hidden agency only to a resident already on it", () => {
    expect(agencyChoices(agencies, null).map((a) => a.key)).toEqual(["dwihn"]);
    expect(agencyChoices(agencies, "ochn").map((a) => a.key)).toEqual(["dwihn", "ochn"]);
  });
});
