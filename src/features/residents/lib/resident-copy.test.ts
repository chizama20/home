import { describe, expect, it } from "vitest";

import {
  accessLine,
  accessWhat,
  addResidentErrors,
  ageOn,
  allergyLine,
  calendarDate,
  contactErrors,
  displayName,
  dnrLine,
  faceSheetErrors,
  listBadges,
  listDetail,
  listName,
  moveDateError,
  registerLines,
  sortContacts,
  telHref,
} from "./resident-copy";

// Fake people only (no resident data until the BAA): "Test Person".
const names = { firstName: "Test", lastName: "Person", preferredName: "Tess" };

describe("names", () => {
  it("reads the full name with the name they go by", () => {
    expect(displayName(names)).toBe("Test (Tess) Person");
    expect(displayName({ ...names, preferredName: null })).toBe("Test Person");
    expect(displayName({ ...names, preferredName: "Test" })).toBe("Test Person");
  });

  it("lists them by the name they go by", () => {
    expect(listName(names)).toBe("Tess Person");
    expect(listName({ ...names, preferredName: null })).toBe("Test Person");
  });
});

describe("ages and dates", () => {
  it("counts whole years, birthdays included", () => {
    expect(ageOn("1944-12-22", "2026-12-22")).toBe(82);
    expect(ageOn("1944-12-23", "2026-12-22")).toBe(81);
    expect(ageOn("1944-02-29", "2026-02-28")).toBe(81);
    expect(ageOn("1944-02-29", "2026-03-01")).toBe(82);
  });

  it("reads a calendar date with its year", () => {
    expect(calendarDate("2026-03-03")).toBe("Mar 3, 2026");
  });

  it("shows the age and room, never the birth date", () => {
    expect(listDetail({ dob: "1944-12-22", room: "3" }, "2026-12-22")).toBe("82 · Room 3");
    expect(listDetail({ dob: "1944-12-22", room: null }, "2026-12-22")).toBe("82");
  });
});

describe("badges and the Need to know lines", () => {
  it("badges only DNR and allergies", () => {
    expect(listBadges({ dnrStatus: "dnr", allergyStatus: "has_allergies" })).toEqual([
      { label: "DNR", tone: "destructive" },
      { label: "Allergies", tone: "warning" },
    ]);
    expect(listBadges({ dnrStatus: "no_dnr", allergyStatus: "none_known" })).toEqual([]);
    expect(listBadges({ dnrStatus: "not_recorded", allergyStatus: "not_recorded" })).toEqual([]);
  });

  it("states DNR in words, amber for admins when not recorded", () => {
    expect(dnrLine("dnr", false)).toEqual({ label: "DNR", tone: "destructive" });
    expect(dnrLine("no_dnr", true)).toEqual({ label: "No DNR", tone: "neutral" });
    expect(dnrLine("not_recorded", true).tone).toBe("warning");
    expect(dnrLine("not_recorded", false)).toEqual({ label: "DNR status not recorded", tone: "neutral" });
  });

  it("states allergies", () => {
    expect(allergyLine("has_allergies", "Penicillin")).toEqual({ text: "Penicillin", tone: "warning" });
    expect(allergyLine("none_known", null).text).toBe("No known allergies");
    expect(allergyLine("not_recorded", null).text).toBe("Not recorded");
  });
});

describe("contacts", () => {
  const contact = (contactId: string, isEmergency: boolean, sortOrder: number) => ({ contactId, isEmergency, sortOrder });

  it("puts emergency contacts first, then the admin's order", () => {
    const sorted = sortContacts([contact("a", false, 0), contact("b", true, 2), contact("c", false, 1), contact("d", true, 1)]);
    expect(sorted.map((c) => c.contactId)).toEqual(["d", "b", "a", "c"]);
  });

  it("builds tel: links from phones as typed", () => {
    expect(telHref("(313) 555-0100")).toBe("tel:3135550100");
    expect(telHref("+1 313.555.0100 x12")).toBe("tel:+13135550100;ext=12");
    expect(telHref("313-555-0100 ext. 4")).toBe("tel:3135550100;ext=4");
    expect(telHref("   ")).toBeNull();
  });

  it("checks a contact's fields", () => {
    const ok = {
      role: "physician" as const,
      name: "Test Clinic",
      organization: "",
      phone: "(313) 555-0100",
      altPhone: "",
      email: "",
      address: "",
      isEmergency: false,
    };
    expect(contactErrors(ok)).toEqual({});
    expect(contactErrors({ ...ok, name: " ", phone: "call me", email: "nope" })).toEqual({
      name: "Enter the name",
      phone: "Enter a phone number",
      email: "Enter an email address",
    });
  });
});

describe("the register", () => {
  const row = (extra: Partial<Parameters<typeof registerLines>[0]>) => ({
    admittedOn: "2026-03-03",
    admission: "move_in" as const,
    dischargedOn: null,
    discharge: null,
    dischargeTo: null,
    toHomeName: null,
    ...extra,
  });

  it("reads each stay's dates and where they went", () => {
    expect(registerLines(row({}))).toEqual({ admitted: "Moved in Mar 3, 2026", left: "Living here" });
    expect(registerLines(row({ dischargedOn: "2026-06-01", discharge: "moved_out", dischargeTo: "Test Place" }))).toEqual({
      admitted: "Moved in Mar 3, 2026",
      left: "Moved out Jun 1, 2026 → Test Place",
    });
    expect(
      registerLines(row({ admission: "transfer_in", dischargedOn: "2026-06-01", discharge: "transfer_out", toHomeName: "Dixie" })),
    ).toEqual({ admitted: "Moved from another home Mar 3, 2026", left: "Moved to Dixie Jun 1, 2026" });
    expect(registerLines(row({ dischargedOn: "2026-06-01", discharge: "transfer_out" })).left).toBe(
      "Moved to another home Jun 1, 2026",
    );
  });
});

describe("recent access", () => {
  const TZ = "America/Detroit";
  const NOW = Date.UTC(2026, 11, 22, 20, 0); // Tue Dec 22, 3:00 PM

  it("says who looked and when", () => {
    expect(accessLine({ memberName: "Jane Doe", at: NOW - 46 * 60_000, kind: "profile" }, NOW, TZ)).toBe(
      "Viewed by Jane D. · Today 2:14 PM",
    );
    expect(accessLine({ memberName: "Jane Doe", at: NOW - 24 * 3_600_000, kind: "list" }, NOW, TZ)).toBe(
      "Opened the list · Jane D. · Yesterday 3:00 PM",
    );
    expect(accessLine({ memberName: null, at: NOW - 2 * 86_400_000, kind: "profile" }, NOW, TZ)).toBe(
      "Viewed by A former member · Dec 20",
    );
  });

  it("says what was opened in the org log", () => {
    expect(accessWhat({ kind: "profile", residentName: "Tess Person", homeName: "Merritt" })).toBe("Viewed Tess Person");
    expect(accessWhat({ kind: "list", residentName: null, homeName: "Merritt" })).toBe("Opened the Merritt list");
    expect(accessWhat({ kind: "list", residentName: null, homeName: null })).toBe("Opened a residents list");
    expect(accessWhat({ kind: "document_view", residentName: "Tess Person", homeName: null, documentType: "dnrOrder" })).toBe(
      "Opened the DNR order of Tess Person",
    );
    expect(accessWhat({ kind: "document_download", residentName: "Tess Person", homeName: null, documentType: null })).toBe(
      "Downloaded a document of Tess Person",
    );
  });
});

describe("form checks", () => {
  const today = "2026-12-22";
  const ok = { firstName: "Test", lastName: "Person", dob: "1944-12-22", admittedOn: "2026-12-01", homeId: "h1" };

  it("accepts the five fields", () => {
    expect(addResidentErrors(ok, today)).toEqual({});
  });

  it("names each problem", () => {
    expect(addResidentErrors({ firstName: "", lastName: "x".repeat(51), dob: "1944-02-30", admittedOn: "", homeId: "" }, today)).toEqual({
      firstName: "Enter the first name",
      lastName: "Keep it to 50 characters or fewer",
      dob: "Enter the date of birth",
      admittedOn: "Enter the move-in date",
      homeId: "Pick a home",
    });
    expect(addResidentErrors({ ...ok, dob: "2027-01-01" }, today).dob).toBe("The date of birth can't be in the future");
    expect(addResidentErrors({ ...ok, dob: "1900-01-01" }, today).dob).toBe("Check the year");
    expect(addResidentErrors({ ...ok, admittedOn: "2027-01-01" }, today).admittedOn).toBe("Enter today or an earlier date");
    expect(addResidentErrors({ ...ok, admittedOn: "1940-01-01" }, today).admittedOn).toBe(
      "Move-in can't be before the birth date",
    );
  });

  it("checks a move date against the stay and today", () => {
    expect(moveDateError("2026-12-10", "2026-12-01", today)).toBeNull();
    expect(moveDateError("2026-12-01", "2026-12-01", today)).toBeNull();
    expect(moveDateError("2026-11-30", "2026-12-01", today)).toBe("Pick Dec 1, 2026 or later (their move-in)");
    expect(moveDateError("2026-12-23", "2026-12-01", today)).toBe("Enter today or an earlier date");
    expect(moveDateError("", "2026-12-01", today)).toBe("Enter the date");
  });

  it("requires the allergies when there are some", () => {
    const sheet = {
      preferredName: "",
      room: "",
      dnrStatus: "dnr" as const,
      allergyStatus: "has_allergies" as const,
      allergies: " ",
      diet: "",
      mobility: "x".repeat(201),
    };
    expect(faceSheetErrors(sheet)).toEqual({ allergies: "List the allergies", mobility: "Keep it to 200 characters or fewer" });
    expect(faceSheetErrors({ ...sheet, allergyStatus: "none_known", mobility: "" })).toEqual({});
  });
});
