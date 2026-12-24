// Resident rules (Step 10a, docs/step-10-phase0-domain-model.md §2.1, §3.1–
// §3.3, §10), shared by the server and the UI. Free of server imports so the
// Next.js app can bundle it.
//
// PRIVACY: every message here is fixed text. None may ever include a value a
// person typed about a resident (names, dates, phones, allergies...): error
// messages and ConvexError.data are a PHI channel (§10).
//
// Validators return a result instead of throwing, so the forms can show the
// same message inline. The mutations throw it as
// `appError("VALIDATION", message, field)` once AppErrorField lists the
// ResidentField names (lib/errors.ts, with the 10a schema).
//
// Calendar dates (DOB, move-in, move-out) are "YYYY-MM-DD" strings and are
// compared as strings; never instants (PLAN.md §6).
import type { Id } from "../_generated/dataModel";
import { isValidEmail, normalizeEmail } from "./emailAddress";
import type { DocumentContentType, DocumentType } from "./residentDocumentRules";
import { formatMonthDay, isLocalDate } from "./localTime";

export const NAME_MAX = 50;
// Face-sheet sized on purpose: allergies, diet, mobility, where to, contact
// address, identity extras.
export const SHORT_TEXT_MAX = 200;
export const ROOM_MAX = 20;
export const MHWIN_ID_MAX = 20;
export const PHONE_MAX = 30;
export const CONTACT_NAME_MAX = 80;
export const ORGANIZATION_MAX = 80;
export const GENDER_IDENTITY_MAX = 50;
export const RELIGIOUS_PREFERENCE_MAX = 100;
// The oldest date of birth accepted, in years before today.
export const DOB_MAX_YEARS = 120;
// Size bounds (Precious AFC: ≤ 18 residents).
export const MAX_RESIDENTS_PER_ORG = 500;
export const MAX_CONTACTS = 20;
export const MAX_STAYS = 50;
// One of each INSURANCE_TYPES (the schema's array bound).
export const MAX_INSURANCE_TYPES = 5;

export const RESIDENT_STATUSES = ["current", "moved_out", "entered_in_error"] as const;
export type ResidentStatus = (typeof RESIDENT_STATUSES)[number];

// The face sheet's most prominent fact (R 400.689). Starts not_recorded.
export const DNR_STATUSES = ["not_recorded", "dnr", "no_dnr"] as const;
export type DnrStatus = (typeof DNR_STATUSES)[number];

export const ALLERGY_STATUSES = ["not_recorded", "none_known", "has_allergies"] as const;
export type AllergyStatus = (typeof ALLERGY_STATUSES)[number];

export const CONTACT_ROLES = [
  "guardian",
  "representative",
  "family",
  "case_manager",
  "placing_agency",
  "physician",
  "hospital",
  "pharmacy",
  "other",
] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

// Admin only.
export const SERVICE_TYPES = ["IDD", "AMI"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

// Admin only; the type of cover, never a member or ID number.
export const INSURANCE_TYPES = ["medicaid", "medicare", "private", "va", "other"] as const;
export type InsuranceType = (typeof INSURANCE_TYPES)[number];

export const MARITAL_STATUSES = ["single", "married", "divorced", "widowed", "other"] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];

export const ADMISSION_KINDS = ["move_in", "transfer_in"] as const;
export type AdmissionKind = (typeof ADMISSION_KINDS)[number];

export const DISCHARGE_KINDS = ["moved_out", "transfer_out"] as const;
export type DischargeKind = (typeof DISCHARGE_KINDS)[number];

export const DISCHARGE_REASONS = ["moved_elsewhere", "hospital_or_nursing", "deceased", "other"] as const;
export type DischargeReason = (typeof DISCHARGE_REASONS)[number];

// Form inputs a resident validation error can point at.
export type ResidentField =
  | "firstName"
  | "lastName"
  | "preferredName"
  | "dob"
  | "room"
  | "mhwinId"
  | "allergies"
  | "diet"
  | "mobility"
  | "insuranceTypes"
  | "genderIdentity"
  | "formerAddress"
  | "religiousPreference"
  | "funeralArrangements"
  | "admittedOn"
  | "dischargedOn"
  | "dischargeTo"
  | "contactName"
  | "organization"
  | "phone"
  | "altPhone"
  | "email"
  | "address"
  // Documents and weights (Step 10b, lib/residentDocumentRules.ts).
  | "file"
  | "documentType"
  | "title"
  | "completedOn"
  | "measuredOn"
  | "pounds";

export type Checked<T> = { ok: true; value: T } | { ok: false; field: ResidentField; message: string };

export function fail(field: ResidentField, message: string): { ok: false; field: ResidentField; message: string } {
  return { ok: false, field, message };
}

// True for a real "YYYY-MM-DD" date (Feb 29 only in leap years).
export function isCalendarDate(value: string): boolean {
  return isLocalDate(value);
}

// Trimmed text: undefined when blank and optional; refused when blank and
// required, or longer than `max`.
export function cleanText(
  value: string,
  field: ResidentField,
  options: { max: number; required: boolean },
): Checked<string | undefined> {
  const trimmed = value.trim();
  if (trimmed === "") return options.required ? fail(field, "This can't be blank") : { ok: true, value: undefined };
  if (trimmed.length > options.max) return fail(field, `Keep it to ${options.max} characters or fewer`);
  return { ok: true, value: trimmed };
}

// An identifier, never a sentence: letters, digits and hyphens.
export function cleanMhwinId(value: string): Checked<string | undefined> {
  const text = cleanText(value, "mhwinId", { max: MHWIN_ID_MAX, required: false });
  if (!text.ok || text.value === undefined) return text;
  if (!/^[A-Za-z0-9-]+$/.test(text.value)) return fail("mhwinId", "Use letters, numbers and hyphens only");
  return text;
}

export const PHONE_PATTERN = /^\+?[0-9 ().-]*[0-9][0-9 ().-]*(\s*(x|ext\.?)\s*[0-9]+)?$/i;

// Digits, spaces, + ( ) - . and an "x" / "ext" extension; stored as typed.
export function cleanPhone(value: string, field: "phone" | "altPhone"): Checked<string | undefined> {
  const text = cleanText(value, field, { max: PHONE_MAX, required: false });
  if (!text.ok || text.value === undefined) return text;
  if (!PHONE_PATTERN.test(text.value)) return fail(field, "Enter a phone number");
  return text;
}

// A contact's email, normalized (admin only).
export function cleanContactEmail(value: string): Checked<string | undefined> {
  const email = normalizeEmail(value);
  if (email === "") return { ok: true, value: undefined };
  if (!isValidEmail(email)) return fail("email", "Enter a valid email");
  return { ok: true, value: email };
}

// Allergies text is required with has_allergies and cleared otherwise.
export function cleanAllergies(
  allergyStatus: AllergyStatus,
  allergies: string | undefined,
): Checked<{ allergyStatus: AllergyStatus; allergies: string | undefined }> {
  if (allergyStatus !== "has_allergies") return { ok: true, value: { allergyStatus, allergies: undefined } };
  const text = cleanText(allergies ?? "", "allergies", { max: SHORT_TEXT_MAX, required: false });
  if (!text.ok) return text;
  if (text.value === undefined) return fail("allergies", "List the allergies");
  return { ok: true, value: { allergyStatus, allergies: text.value } };
}

// Distinct types in the canonical order (so at most MAX_INSURANCE_TYPES).
export function cleanInsuranceTypes(types: readonly InsuranceType[]): Checked<InsuranceType[]> {
  const unique = INSURANCE_TYPES.filter((type) => types.includes(type));
  if (unique.length !== types.length) return fail("insuranceTypes", "Pick each insurance type once");
  return { ok: true, value: unique };
}

export type ResidentDetails = {
  maritalStatus?: MaritalStatus;
  veteran?: boolean;
  genderIdentity?: string;
  formerAddress?: string;
  religiousPreference?: string;
  funeralArrangements?: string;
};

// The identity extras, trimmed and length-checked; blank text is dropped.
export function cleanDetails(details: ResidentDetails): Checked<ResidentDetails> {
  const out: ResidentDetails = {};
  if (details.maritalStatus !== undefined) out.maritalStatus = details.maritalStatus;
  if (details.veteran !== undefined) out.veteran = details.veteran;
  const texts = [
    ["genderIdentity", GENDER_IDENTITY_MAX],
    ["formerAddress", SHORT_TEXT_MAX],
    ["religiousPreference", RELIGIOUS_PREFERENCE_MAX],
    ["funeralArrangements", SHORT_TEXT_MAX],
  ] as const;
  for (const [field, max] of texts) {
    const value = details[field];
    if (value === undefined) continue;
    const text = cleanText(value, field, { max, required: false });
    if (!text.ok) return text;
    if (text.value !== undefined) out[field] = text.value;
  }
  return { ok: true, value: out };
}

// "tel:+15551234567;ext=12" for a phone cleanPhone accepted.
export function telHref(phone: string): string {
  const match = /^(.*?)(?:\s*(?:x|ext\.?)\s*([0-9]+))?$/i.exec(phone.trim());
  const main = match?.[1] ?? phone;
  const digits = main.replace(/[^0-9]/g, "");
  const plus = main.trim().startsWith("+") ? "+" : "";
  return `tel:${plus}${digits}${match?.[2] ? `;ext=${match[2]}` : ""}`;
}

// Whole years on `today`. A Feb 29 birthday turns a year older on Mar 1 in
// other years.
export function ageOn(dob: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(dob.slice(0, 4));
  return today.slice(5) >= dob.slice(5) ? years : years - 1;
}

// A real date, not after today, at most DOB_MAX_YEARS ago.
export function validateDob(dob: string, today: string): Checked<string> {
  if (!isCalendarDate(dob)) return fail("dob", "Enter a valid date of birth");
  if (dob > today) return fail("dob", "The date of birth can't be in the future");
  const oldest = `${String(Number(today.slice(0, 4)) - DOB_MAX_YEARS).padStart(4, "0")}${today.slice(4)}`;
  if (dob < oldest) return fail("dob", "Check the year of birth");
  return { ok: true, value: dob };
}

export type StayDates = { admittedOn: string; dischargedOn?: string };

// A new or edited stay's dates: dob ≤ admittedOn ≤ today; admittedOn ≤
// dischargedOn ≤ today; on or after every earlier stay's move-out (no
// overlap; a same-day move is fine). Earlier stays must all be closed.
export function validateStayDates(input: {
  dob: string;
  admittedOn: string;
  dischargedOn?: string;
  today: string;
  previousStays: readonly StayDates[];
}): Checked<null> {
  const { dob, admittedOn, dischargedOn, today } = input;
  if (!isCalendarDate(admittedOn)) return fail("admittedOn", "Enter a valid move-in date");
  if (admittedOn > today) return fail("admittedOn", "The move-in date can't be in the future");
  if (admittedOn < dob) return fail("admittedOn", "The move-in date is before the date of birth");
  for (const stay of input.previousStays) {
    if (stay.dischargedOn === undefined) return fail("admittedOn", "This resident already lives at a home");
    if (admittedOn < stay.dischargedOn) {
      return fail("admittedOn", "The move-in date is before their last move-out");
    }
  }
  if (dischargedOn !== undefined) {
    if (!isCalendarDate(dischargedOn)) return fail("dischargedOn", "Enter a valid move-out date");
    if (dischargedOn > today) return fail("dischargedOn", "The move-out date can't be in the future");
    if (dischargedOn < admittedOn) return fail("dischargedOn", "The move-out date is before the move-in date");
  }
  return { ok: true, value: null };
}

// The open stay (no move-out yet), or null. A current resident has exactly
// one; anyone else has none.
export function openStay<S extends StayDates>(stays: readonly S[]): S | null {
  return stays.find((stay) => stay.dischargedOn === undefined) ?? null;
}

function formatDateWithYear(date: string): string {
  return `${formatMonthDay(date)}, ${date.slice(0, 4)}`;
}

// A register line's dates: "Living here since Jan 5, 2026", "Moved out
// Mar 3, 2026", "Moved out Mar 3, 2026 → Dixie" (a move to another home of
// the org, `toHomeName`). Never dischargeTo: that is admin-only free text.
export function describeStay(
  stay: StayDates & { discharge?: DischargeKind },
  toHomeName: string | null,
): string {
  if (stay.dischargedOn === undefined) return `Living here since ${formatDateWithYear(stay.admittedOn)}`;
  const moved = `Moved out ${formatDateWithYear(stay.dischargedOn)}`;
  return stay.discharge === "transfer_out" && toHomeName !== null ? `${moved} → ${toHomeName}` : moved;
}

type Names = { firstName: string; lastName: string; preferredName?: string };

// "Mary (Maggie) Jones" on the profile.
export function displayName(resident: Names): string {
  return resident.preferredName
    ? `${resident.firstName} (${resident.preferredName}) ${resident.lastName}`
    : `${resident.firstName} ${resident.lastName}`;
}

// "Maggie Jones" in lists: the preferred name when there is one.
export function listName(resident: Names): string {
  return `${resident.preferredName || resident.firstName} ${resident.lastName}`;
}

// The field names whose values differ between `before` and `after`: the
// only thing an audit row says about a resident's data (§10). A missing
// value and null are the same (null clears a field).
export function changedFields<T extends object, K extends keyof T & string>(
  before: T,
  after: Partial<T>,
  keys: readonly K[],
): K[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return keys.filter((key) => key in after && !same(before[key], after[key]));
}

// The resident fields the projections read. Admin-only fields are listed so
// a test can prove the projections drop them.
export type ResidentRecord = {
  _id: Id<"residents">;
  homeId: Id<"homes">;
  status: ResidentStatus;
  firstName: string;
  lastName: string;
  preferredName?: string;
  dob: string;
  room?: string;
  dnrStatus: DnrStatus;
  allergyStatus: AllergyStatus;
  allergies?: string;
  diet?: string;
  mobility?: string;
  mhwinId?: string;
  serviceType?: ServiceType;
  insuranceTypes?: InsuranceType[];
  details?: ResidentDetails;
  fundingAgencyKey?: string;
};

export type ContactRecord = {
  _id: Id<"residentContacts">;
  role: ContactRole;
  name: string;
  organization?: string;
  phone?: string;
  altPhone?: string;
  email?: string;
  address?: string;
  isEmergency: boolean;
  sortOrder: number;
};

// A staff-visible document (Step 10b): the caller reads only staffCanView,
// non-voided rows, through their own index. storageId is never read here.
export type StaffDocumentRecord = {
  _id: Id<"residentDocuments">;
  type: DocumentType;
  title?: string;
  completedOn: string;
  contentType: DocumentContentType;
};

// THE STAFF/ADMIN BOUNDARY (§5.1, §7.1). Explicit picks only, never a
// spread, so an admin field added to the record can't reach staff.
export function toStaffListRow(resident: ResidentRecord) {
  return {
    residentId: resident._id,
    firstName: resident.firstName,
    lastName: resident.lastName,
    preferredName: resident.preferredName ?? null,
    dob: resident.dob,
    room: resident.room ?? null,
    dnrStatus: resident.dnrStatus,
    allergyStatus: resident.allergyStatus,
  };
}

// The face sheet staff see (admins see it too, at the top of the profile).
// Contacts: emergency first, then sortOrder; never email or address.
export function toStaffFaceSheet(
  resident: ResidentRecord,
  home: { name: string },
  contacts: readonly ContactRecord[],
  documents: readonly StaffDocumentRecord[],
) {
  return {
    residentId: resident._id,
    firstName: resident.firstName,
    lastName: resident.lastName,
    preferredName: resident.preferredName ?? null,
    dob: resident.dob,
    room: resident.room ?? null,
    homeId: resident.homeId,
    homeName: home.name,
    status: resident.status,
    dnrStatus: resident.dnrStatus,
    allergyStatus: resident.allergyStatus,
    allergies: resident.allergies ?? null,
    diet: resident.diet ?? null,
    mobility: resident.mobility ?? null,
    contacts: [...contacts]
      .sort((a, b) => Number(b.isEmergency) - Number(a.isEmergency) || a.sortOrder - b.sortOrder)
      .map((contact) => ({
        contactId: contact._id,
        role: contact.role,
        name: contact.name,
        organization: contact.organization ?? null,
        phone: contact.phone ?? null,
        altPhone: contact.altPhone ?? null,
        isEmergency: contact.isEmergency,
      })),
    // Newest first.
    documents: [...documents]
      .sort((a, b) => b.completedOn.localeCompare(a.completedOn))
      .map((document) => ({
        documentId: document._id,
        type: document.type,
        title: document.title ?? null,
        completedOn: document.completedOn,
        contentType: document.contentType,
      })),
  };
}
