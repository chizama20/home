import { describe, expect, it } from "vitest";

import { downloadedNotice, notApprovedText } from "./download";

describe("downloadedNotice", () => {
  it("says how many people are in the file", () => {
    expect(downloadedNotice({ memberCount: 12 })).toBe("Downloaded 12 people's hours.");
    expect(downloadedNotice({ memberCount: 1 })).toBe("Downloaded 1 person's hours.");
  });
});

describe("notApprovedText", () => {
  it("warns before downloading who the file leaves out", () => {
    expect(notApprovedText(0)).toBeNull();
    expect(notApprovedText(1)).toBe("1 person isn't approved yet and won't be in this file.");
    expect(notApprovedText(3)).toBe("3 people aren't approved yet and won't be in this file.");
  });
});
