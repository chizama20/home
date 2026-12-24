import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadedNotice, notApprovedText, saveCsv } from "./download";

describe("downloadedNotice", () => {
  it("says how many people are in the file", () => {
    expect(downloadedNotice({ memberCount: 12, skipped: { reopened: 0 } })).toBe("Downloaded 12 people's hours.");
    expect(downloadedNotice({ memberCount: 1, skipped: { reopened: 0 } })).toBe("Downloaded 1 person's hours.");
  });

  it("says when reopened timesheets were left out", () => {
    expect(downloadedNotice({ memberCount: 9, skipped: { reopened: 1 } })).toBe(
      "Downloaded 9 people's hours. 1 reopened timesheet isn't in it.",
    );
    expect(downloadedNotice({ memberCount: 9, skipped: { reopened: 2 } })).toBe(
      "Downloaded 9 people's hours. 2 reopened timesheets aren't in it.",
    );
  });
});

describe("notApprovedText", () => {
  it("warns before downloading who the file leaves out", () => {
    expect(notApprovedText(0)).toBeNull();
    expect(notApprovedText(1)).toBe("1 person isn't approved yet and won't be in this file.");
    expect(notApprovedText(3)).toBe("3 people aren't approved yet and won't be in this file.");
  });

  it("gives no count when the page couldn't list everyone", () => {
    expect(notApprovedText(null)).toBe("People who aren't approved yet won't be in this file.");
  });
});

describe("saveCsv (review S8)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("clicks a download link and frees the file a second later", () => {
    vi.useFakeTimers();
    const link = { href: "", download: "", click: vi.fn(), remove: vi.fn() };
    const append = vi.fn();
    const revoke = vi.fn();
    vi.stubGlobal("document", { createElement: () => link, body: { append } });
    vi.stubGlobal("window", { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) });
    vi.stubGlobal("URL", { createObjectURL: () => "blob:hours", revokeObjectURL: revoke });

    saveCsv("hours.csv", "Name,Hours\n");

    expect(append).toHaveBeenCalledWith(link);
    expect(link).toMatchObject({ href: "blob:hours", download: "hours.csv" });
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revoke).toHaveBeenCalledWith("blob:hours");
  });
});
