import type { Id } from "../_generated/dataModel";
import { describe, expect, test } from "vitest";
import {
  ageOn,
  ALLERGY_STATUSES,
  changedFields,
  cleanAllergies,
  cleanContactEmail,
  cleanInsuranceTypes,
  cleanMhwinId,
  cleanPhone,
  cleanText,
  CONTACT_ROLES,
  type ContactRecord,
  describeStay,
  displayName,
  DNR_STATUSES,
  isCalendarDate,
  listName,
  NAME_MAX,
  openStay,
  type ResidentRecord,
  telHref,
  toStaffFaceSheet,
  toStaffListRow,
  validateDob,
  validateStayDates,
} from "./residentRules";

const TODAY = "2026-12-22";

// A resident with every field set, admin-only ones included, each holding a
// marker so a leak shows up by value as well as by key.
const RESIDENT: ResidentRecord = {
  _id: "r1" as Id<"residents">,
  homeId: "h1" as Id<"homes">,
  status: "current",
  firstName: "Mary",
  lastName: "Jones",
  preferredName: "Maggie",
  dob: "1944-05-01",
  room: "3",
  dnrStatus: "dnr",
  allergyStatus: "has_allergies",
  allergies: "Penicillin",
  diet: "Soft",
  mobility: "Walker",
  mhwinId: "ADMIN-MHWIN",
  serviceType: "IDD",
  insuranceTypes: ["medicaid"],
  details: { veteran: true, formerAddress: "ADMIN-ADDRESS" },
  fundingAgencyKey: "ADMIN-AGENCY",
};

const CONTACT: ContactRecord = {
  _id: "c1" as Id<"residentContacts">,
  role: "guardian",
  name: "Ann Jones",
  organization: "County",
  phone: "555-0100",
  altPhone: "555-0101",
  email: "admin-only@example.com",
  address: "ADMIN-CONTACT-ADDRESS",
  isEmergency: false,
  sortOrder: 0,
};

function fieldOf(result: { ok: boolean; field?: string }) {
  return result.ok ? null : result.field;
}

describe("enums", () => {
  test("match the domain model", () => {
    expect(DNR_STATUSES).toEqual(["not_recorded", "dnr", "no_dnr"]);
    expect(ALLERGY_STATUSES).toEqual(["not_recorded", "none_known", "has_allergies"]);
    expect(CONTACT_ROLES).toEqual([
      "guardian",
      "representative",
      "family",
      "case_manager",
      "placing_agency",
      "physician",
      "hospital",
      "pharmacy",
      "other",
    ]);
  });
});

describe("text fields", () => {
  test("cleanText trims, blanks optional fields, refuses blank required and over-long text", () => {
    expect(cleanText("  Mary ", "firstName", { max: NAME_MAX, required: true })).toEqual({ ok: true, value: "Mary" });
    expect(cleanText("   ", "preferredName", { max: NAME_MAX, required: false })).toEqual({ ok: true, value: undefined });
    expect(fieldOf(cleanText(" ", "firstName", { max: NAME_MAX, required: true }))).toBe("firstName");
    expect(cleanText("x".repeat(NAME_MAX), "lastName", { max: NAME_MAX, required: true }).ok).toBe(true);
    expect(fieldOf(cleanText("x".repeat(NAME_MAX + 1), "lastName", { max: NAME_MAX, required: true }))).toBe("lastName");
  });

  test("messages never repeat what was typed", () => {
    const typed = "ZZSENTINEL".repeat(30);
    for (const result of [
      cleanText(typed, "allergies", { max: 200, required: true }),
      cleanMhwinId("ZZSENTINEL here"),
      cleanPhone("ZZSENTINEL", "phone"),
      cleanContactEmail("ZZSENTINEL"),
      validateDob("ZZSENTINEL", TODAY),
    ]) {
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain("ZZSENTINEL");
    }
  });

  test("cleanMhwinId: letters, digits and hyphens, at most 20", () => {
    expect(cleanMhwinId(" AB-123 ")).toEqual({ ok: true, value: "AB-123" });
    expect(cleanMhwinId("")).toEqual({ ok: true, value: undefined });
    expect(fieldOf(cleanMhwinId("AB 123"))).toBe("mhwinId");
    expect(fieldOf(cleanMhwinId("A".repeat(21)))).toBe("mhwinId");
  });

  test("cleanPhone accepts common formats and extensions, refuses words", () => {
    for (const phone of ["555-0100", "(616) 555-0100", "+1 616.555.0100", "616-555-0100 x12", "616 555 0100 ext. 7"]) {
      expect(cleanPhone(phone, "phone")).toEqual({ ok: true, value: phone });
    }
    expect(fieldOf(cleanPhone("call mom", "altPhone"))).toBe("altPhone");
    expect(fieldOf(cleanPhone("()", "phone"))).toBe("phone");
    expect(fieldOf(cleanPhone("1".repeat(31), "phone"))).toBe("phone");
  });

  test("telHref keeps digits, a leading + and the extension", () => {
    expect(telHref("(616) 555-0100")).toBe("tel:6165550100");
    expect(telHref("+1 616.555.0100")).toBe("tel:+16165550100");
    expect(telHref("616-555-0100 x12")).toBe("tel:6165550100;ext=12");
    expect(telHref("616 555 0100 ext. 7")).toBe("tel:6165550100;ext=7");
  });

  test("cleanContactEmail normalizes and checks the shape", () => {
    expect(cleanContactEmail(" Ann@Example.COM ")).toEqual({ ok: true, value: "ann@example.com" });
    expect(cleanContactEmail("")).toEqual({ ok: true, value: undefined });
    expect(fieldOf(cleanContactEmail("ann@"))).toBe("email");
  });

  test("cleanAllergies: required with has_allergies, cleared otherwise", () => {
    expect(cleanAllergies("has_allergies", " Penicillin ")).toEqual({
      ok: true,
      value: { allergyStatus: "has_allergies", allergies: "Penicillin" },
    });
    expect(fieldOf(cleanAllergies("has_allergies", "  "))).toBe("allergies");
    expect(fieldOf(cleanAllergies("has_allergies", "x".repeat(201)))).toBe("allergies");
    expect(cleanAllergies("none_known", "Penicillin")).toEqual({
      ok: true,
      value: { allergyStatus: "none_known", allergies: undefined },
    });
  });

  test("cleanInsuranceTypes: distinct, canonical order", () => {
    expect(cleanInsuranceTypes(["va", "medicaid"])).toEqual({ ok: true, value: ["medicaid", "va"] });
    expect(fieldOf(cleanInsuranceTypes(["va", "va"]))).toBe("insuranceTypes");
  });
});

describe("dates", () => {
  test("isCalendarDate: real dates only, Feb 29 in leap years", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2026-02-29")).toBe(false);
    expect(isCalendarDate("2026-2-1")).toBe(false);
  });

  test("ageOn: whole years, the birthday itself, and Feb 29 birthdays", () => {
    expect(ageOn("1944-05-01", "2026-04-30")).toBe(81);
    expect(ageOn("1944-05-01", "2026-05-01")).toBe(82);
    expect(ageOn("1944-02-29", "2027-02-28")).toBe(82);
    expect(ageOn("1944-02-29", "2027-03-01")).toBe(83);
    expect(ageOn("1944-02-29", "2028-02-29")).toBe(84);
    expect(ageOn("2026-12-22", TODAY)).toBe(0);
  });

  test("validateDob: real, not in the future, at most 120 years ago", () => {
    expect(validateDob("1944-05-01", TODAY)).toEqual({ ok: true, value: "1944-05-01" });
    expect(validateDob(TODAY, TODAY).ok).toBe(true);
    expect(fieldOf(validateDob("2026-12-23", TODAY))).toBe("dob");
    expect(validateDob("1906-12-22", TODAY).ok).toBe(true);
    expect(fieldOf(validateDob("1906-12-21", TODAY))).toBe("dob");
    expect(fieldOf(validateDob("1944-02-30", TODAY))).toBe("dob");
  });

  test("validateStayDates: order, future, overlap and same-day moves", () => {
    const base = { dob: "1944-05-01", today: TODAY, previousStays: [] };
    expect(validateStayDates({ ...base, admittedOn: "2026-01-05" }).ok).toBe(true);
    expect(fieldOf(validateStayDates({ ...base, admittedOn: "2026-12-23" }))).toBe("admittedOn");
    expect(fieldOf(validateStayDates({ ...base, admittedOn: "1944-04-30" }))).toBe("admittedOn");
    expect(validateStayDates({ ...base, admittedOn: "2026-01-05", dischargedOn: "2026-01-05" }).ok).toBe(true);
    expect(fieldOf(validateStayDates({ ...base, admittedOn: "2026-01-05", dischargedOn: "2026-01-04" }))).toBe("dischargedOn");
    expect(fieldOf(validateStayDates({ ...base, admittedOn: "2026-01-05", dischargedOn: "2026-12-23" }))).toBe("dischargedOn");

    const previousStays = [{ admittedOn: "2025-01-01", dischargedOn: "2026-03-03" }];
    expect(validateStayDates({ ...base, previousStays, admittedOn: "2026-03-03" }).ok).toBe(true);
    expect(fieldOf(validateStayDates({ ...base, previousStays, admittedOn: "2026-03-02" }))).toBe("admittedOn");
    expect(fieldOf(validateStayDates({ ...base, previousStays: [{ admittedOn: "2025-01-01" }], admittedOn: "2026-03-03" }))).toBe(
      "admittedOn",
    );
  });
});

describe("register helpers", () => {
  test("openStay finds the stay without a move-out", () => {
    const open = { admittedOn: "2026-03-03" };
    expect(openStay([{ admittedOn: "2025-01-01", dischargedOn: "2026-03-03" }, open])).toBe(open);
    expect(openStay([{ admittedOn: "2025-01-01", dischargedOn: "2026-03-03" }])).toBeNull();
  });

  test("describeStay", () => {
    expect(describeStay({ admittedOn: "2026-01-05" }, null)).toBe("Living here since Jan 5, 2026");
    expect(describeStay({ admittedOn: "2025-01-05", dischargedOn: "2026-03-03", discharge: "moved_out" }, null)).toBe(
      "Moved out Mar 3, 2026",
    );
    expect(
      describeStay({ admittedOn: "2025-01-05", dischargedOn: "2026-03-03", discharge: "transfer_out" }, "Dixie"),
    ).toBe("Moved out Mar 3, 2026 → Dixie");
  });
});

describe("names and changes", () => {
  test("displayName and listName", () => {
    expect(displayName(RESIDENT)).toBe("Mary (Maggie) Jones");
    expect(displayName({ firstName: "Mary", lastName: "Jones" })).toBe("Mary Jones");
    expect(listName(RESIDENT)).toBe("Maggie Jones");
    expect(listName({ firstName: "Mary", lastName: "Jones" })).toBe("Mary Jones");
  });

  test("changedFields names only the fields given that changed; missing equals null", () => {
    expect(
      changedFields(RESIDENT, { room: "4", diet: "Soft", allergies: undefined, mobility: "Walker" }, [
        "room",
        "diet",
        "allergies",
        "mobility",
        "firstName",
      ]),
    ).toEqual(["room", "allergies"]);
    expect(changedFields({ room: undefined as string | undefined }, { room: undefined }, ["room"])).toEqual([]);
    expect(changedFields(RESIDENT, { insuranceTypes: ["medicaid"] }, ["insuranceTypes"])).toEqual([]);
    expect(changedFields(RESIDENT, { insuranceTypes: ["medicaid", "va"] }, ["insuranceTypes"])).toEqual(["insuranceTypes"]);
  });
});

// THE STAFF/ADMIN BOUNDARY: these key lists are §5.1's staff fields. A
// change here is a privacy decision, not a refactor.
describe("staff projections", () => {
  test("toStaffListRow returns exactly the staff list fields", () => {
    const row = toStaffListRow(RESIDENT);
    expect(Object.keys(row).sort()).toEqual(
      ["residentId", "firstName", "lastName", "preferredName", "dob", "room", "dnrStatus", "allergyStatus"].sort(),
    );
    expect(JSON.stringify(row)).not.toMatch(/ADMIN-/);
    expect(toStaffListRow({ ...RESIDENT, preferredName: undefined, room: undefined })).toMatchObject({
      preferredName: null,
      room: null,
    });
  });

  test("toStaffFaceSheet returns exactly the face-sheet fields, contacts without email or address", () => {
    const emergency = { ...CONTACT, _id: "c2" as Id<"residentContacts">, isEmergency: true, sortOrder: 5 };
    // A record with extra admin-side fields: the projection must drop them.
    const document = {
      _id: "d1" as Id<"residentDocuments">,
      type: "dnrOrder" as const,
      completedOn: "2026-01-02",
      contentType: "application/pdf" as const,
      storageId: "ADMIN-STORAGE",
      size: 10,
      uploadedBy: "ADMIN-UPLOADER",
    };
    const sheet = toStaffFaceSheet(RESIDENT, { name: "Maple House" }, [CONTACT, emergency], [document]);
    expect(Object.keys(sheet).sort()).toEqual(
      [
        "residentId",
        "firstName",
        "lastName",
        "preferredName",
        "dob",
        "room",
        "homeId",
        "homeName",
        "status",
        "dnrStatus",
        "allergyStatus",
        "allergies",
        "diet",
        "mobility",
        "contacts",
        "documents",
      ].sort(),
    );
    expect(sheet.documents).toEqual([
      { documentId: "d1", type: "dnrOrder", title: null, completedOn: "2026-01-02", contentType: "application/pdf" },
    ]);
    for (const contact of sheet.contacts) {
      expect(Object.keys(contact).sort()).toEqual(
        ["contactId", "role", "name", "organization", "phone", "altPhone", "isEmergency"].sort(),
      );
    }
    expect(sheet.contacts.map((c) => c.contactId)).toEqual(["c2", "c1"]);
    expect(JSON.stringify(sheet)).not.toMatch(/ADMIN-|admin-only@/);
  });
});
