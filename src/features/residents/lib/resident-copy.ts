import { addLocalDays, formatMonthDay, isLocalDate, localDateString } from "../../../../convex/lib/localTime";
import { formatPunchClock } from "@/features/time-clock/lib/clock-copy";
import { shortName } from "@/lib/names";
import { documentNoun } from "./documents";
import type { DocumentType } from "../../../../convex/lib/residentDocumentRules";
import {
  CONTACT_NAME_MAX,
  DOB_MAX_YEARS,
  GENDER_IDENTITY_MAX,
  INSURANCE_TYPES,
  MARITAL_STATUSES,
  RELIGIOUS_PREFERENCE_MAX,
  type MaritalStatus,
  MHWIN_ID_MAX,
  NAME_MAX,
  ORGANIZATION_MAX,
  PHONE_MAX,
  ROOM_MAX,
  SHORT_TEXT_MAX,
} from "../../../../convex/lib/residentRules";
import type {
  AccessKind,
  AllergyStatus,
  ContactRole,
  DischargeReason,
  DnrStatus,
  InsuranceType,
  RegisterRow,
  ResidentAccessRow,
} from "../types";

// Words and rules for the Residents screens (Step 10a). Limits come from
// convex/lib/residentRules.ts so the forms and the server can't drift.
// Calendar dates are "YYYY-MM-DD" strings; "today" is the home-local date
// the screen passes.

export { GENDER_IDENTITY_MAX, INSURANCE_TYPES, MARITAL_STATUSES, RELIGIOUS_PREFERENCE_MAX, CONTACT_NAME_MAX, MHWIN_ID_MAX, NAME_MAX, ORGANIZATION_MAX, PHONE_MAX, ROOM_MAX, SHORT_TEXT_MAX };

// The hint on every face-sheet text field.
export const FACE_SHEET_HINT = "Only what staff need to know. Don't copy medical records here.";

type Names = { firstName: string; lastName: string; preferredName: string | null };

// The full name: "Mary (Maggie) Jones", or "Mary Jones".
export const displayName = ({ firstName, lastName, preferredName }: Names) =>
  preferredName && preferredName !== firstName
    ? `${firstName} (${preferredName}) ${lastName}`
    : `${firstName} ${lastName}`;

// The name lists use: the name they go by, then the last name.
export const listName = ({ firstName, lastName, preferredName }: Names) =>
  `${preferredName || firstName} ${lastName}`;

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];

// Whole years on `today`. A Feb 29 birthday counts on Mar 1 in other years.
export function ageOn(dob: string, today: string): number {
  const [by, bm, bd] = parts(dob);
  const [ty, tm, td] = parts(today);
  const hadBirthday = tm > bm || (tm === bm && td >= bd);
  return ty - by - (hadBirthday ? 0 : 1);
}

// "Mar 3, 2026".
export const calendarDate = (date: string) => `${formatMonthDay(date)}, ${date.slice(0, 4)}`;

// Under a name in the list: "82 · Room 3" (the age, never the birth date).
export function listDetail(row: { dob: string; room: string | null }, today: string): string {
  const age = String(ageOn(row.dob, today));
  return row.room ? `${age} · Room ${row.room}` : age;
}

export type Tone = "destructive" | "warning" | "neutral";

// The list's badges, only when they matter: red DNR, amber Allergies.
export function listBadges(row: { dnrStatus: DnrStatus; allergyStatus: AllergyStatus }) {
  const badges: { label: string; tone: Tone }[] = [];
  if (row.dnrStatus === "dnr") badges.push({ label: "DNR", tone: "destructive" });
  if (row.allergyStatus === "has_allergies") badges.push({ label: "Allergies", tone: "warning" });
  return badges;
}

// The Need to know card's DNR line, its most prominent fact. Not recorded
// is amber for admins (theirs to fix); staff are told plainly.
export function dnrLine(status: DnrStatus, isAdmin: boolean): { label: string; tone: Tone } {
  switch (status) {
    case "dnr":
      return { label: "DNR", tone: "destructive" };
    case "no_dnr":
      return { label: "No DNR", tone: "neutral" };
    case "not_recorded":
      return { label: "DNR status not recorded", tone: isAdmin ? "warning" : "neutral" };
  }
}

// The allergies line: the list itself (amber), "No known allergies", or
// not recorded.
export function allergyLine(status: AllergyStatus, allergies: string | null): { text: string; tone: Tone } {
  switch (status) {
    case "has_allergies":
      return { text: allergies || "Has allergies", tone: "warning" };
    case "none_known":
      return { text: "No known allergies", tone: "neutral" };
    case "not_recorded":
      return { text: "Not recorded", tone: "neutral" };
  }
}

export const CONTACT_ROLE_LABELS: Record<ContactRole, string> = {
  guardian: "Guardian",
  representative: "Designated representative",
  family: "Family",
  case_manager: "Case manager",
  placing_agency: "Placing agency",
  physician: "Doctor",
  hospital: "Hospital",
  pharmacy: "Pharmacy",
  other: "Other",
};

export const INSURANCE_LABELS: Record<InsuranceType, string> = {
  medicaid: "Medicaid",
  medicare: "Medicare",
  private: "Private",
  va: "VA",
  other: "Other",
};

export const MARITAL_STATUS_LABELS: Record<MaritalStatus, string> = {
  single: "Single",
  married: "Married",
  divorced: "Divorced",
  widowed: "Widowed",
  other: "Other",
};

export const DISCHARGE_REASON_LABELS: Record<DischargeReason, string> = {
  moved_elsewhere: "Moved somewhere else",
  hospital_or_nursing: "Hospital or nursing home",
  deceased: "Passed away",
  other: "Other",
};

// Emergency contacts first, then in the order the admin set.
export function sortContacts<C extends { isEmergency: boolean; sortOrder?: number }>(contacts: readonly C[]): C[] {
  return [...contacts].sort(
    (a, b) => Number(b.isEmergency) - Number(a.isEmergency) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  );
}

// A phone as typed → a tel: link: digits and a leading +, and an
// extension ("x12", "ext. 12") as ";ext=12". Null when there's no number.
export function telHref(phone: string): string | null {
  const [main, ext] = phone.split(/\s*(?:ext\.?|x)\s*/i);
  const digits = main.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  if (digits.replace("+", "").length === 0) return null;
  const extDigits = ext?.replace(/\D/g, "") ?? "";
  return `tel:${digits}${extDigits ? `;ext=${extDigits}` : ""}`;
}

// One register row's dates: "Moved in Mar 3, 2026" (or "Moved from another
// home"), then "Living here", "Moved out Jun 1, 2026 → Test Place" (where
// they went, admin text) or "Moved to Dixie Jun 1, 2026" (another home).
type RegisterDates = Pick<
  RegisterRow,
  "admittedOn" | "admission" | "dischargedOn" | "discharge" | "dischargeTo" | "toHomeName"
>;

export function registerLines(row: RegisterDates): { admitted: string; left: string } {
  const admitted = `${row.admission === "transfer_in" ? "Moved from another home" : "Moved in"} ${calendarDate(row.admittedOn)}`;
  if (row.dischargedOn === null) return { admitted, left: "Living here" };
  const on = calendarDate(row.dischargedOn);
  if (row.discharge === "transfer_out") {
    return { admitted, left: row.toHomeName ? `Moved to ${row.toHomeName} ${on}` : `Moved to another home ${on}` };
  }
  return { admitted, left: `Moved out ${on}${row.dischargeTo ? ` → ${row.dischargeTo}` : ""}` };
}

// "Today 2:14 PM", "Yesterday 9:02 AM", "Dec 20" (the reader's zone).
export function accessWhen(at: number, now: number, timeZone: string): string {
  const day = localDateString(at, timeZone);
  const today = localDateString(now, timeZone);
  const yesterday = addLocalDays(today, -1);
  if (day === today) return `Today ${formatPunchClock(at, timeZone)}`;
  if (day === yesterday) return `Yesterday ${formatPunchClock(at, timeZone)}`;
  return formatMonthDay(day);
}

const who = (memberName: string | null) => (memberName === null ? "A former member" : shortName(memberName));

// One "Recent access" line on a profile: "Viewed by Jane D. · Today
// 2:14 PM", "Opened the list · Jane D. · Dec 20", "Opened the DNR order ·
// Jane D. · Today 9:02 AM".
export function accessLine(
  row: Pick<ResidentAccessRow, "at" | "memberName" | "kind"> & { documentType?: DocumentType | null },
  now: number,
  timeZone: string,
): string {
  const at = accessWhen(row.at, now, timeZone);
  const name = who(row.memberName);
  const doc = row.documentType ? documentNoun(row.documentType) : "a document";
  switch (row.kind) {
    case "profile":
      return `Viewed by ${name} · ${at}`;
    case "list":
      return `Opened the list · ${name} · ${at}`;
    case "document_view":
      return `Opened ${doc} · ${name} · ${at}`;
    case "document_download":
      return `Downloaded ${doc} · ${name} · ${at}`;
  }
}

// The org access log's "what": "Viewed Tess Person", "Opened the Merritt
// list", "Opened the DNR order of Tess Person".
export function accessWhat(row: {
  kind: AccessKind;
  residentName: string | null;
  homeName: string | null;
  documentType?: DocumentType | null;
}): string {
  const resident = row.residentName ?? "a resident";
  const doc = row.documentType ? documentNoun(row.documentType) : "a document";
  switch (row.kind) {
    case "profile":
      return `Viewed ${resident}`;
    case "list":
      return row.homeName ? `Opened the ${row.homeName} list` : "Opened a residents list";
    case "document_view":
      return `Opened ${doc} of ${resident}`;
    case "document_download":
      return `Downloaded ${doc} of ${resident}`;
  }
}

export { who as accessWho };

// ---- Form checks (the server checks again) ----

type Errors<K extends string> = Partial<Record<K, string>>;

const nameProblem = (value: string, label: string, max: number) => {
  const trimmed = value.trim();
  if (trimmed === "") return `Enter the ${label}`;
  return trimmed.length > max ? `Keep it to ${max} characters or fewer` : null;
};

const tooLong = (value: string, max: number) =>
  value.trim().length > max ? `Keep it to ${max} characters or fewer` : null;

const yearsBefore = (date: string, years: number) => `${Number(date.slice(0, 4)) - years}${date.slice(4)}`;

export type AddResidentValues = {
  firstName: string;
  lastName: string;
  dob: string;
  admittedOn: string;
  homeId: string;
};

// The add form's five fields. Dates: a real birth date, not in the future,
// at most 120 years ago; move-in between the birth date and today.
export function addResidentErrors(v: AddResidentValues, today: string): Errors<keyof AddResidentValues> {
  const errors: Errors<keyof AddResidentValues> = {};
  const first = nameProblem(v.firstName, "first name", NAME_MAX);
  if (first) errors.firstName = first;
  const last = nameProblem(v.lastName, "last name", NAME_MAX);
  if (last) errors.lastName = last;
  if (!isLocalDate(v.dob)) errors.dob = "Enter the date of birth";
  else if (v.dob > today) errors.dob = "The date of birth can't be in the future";
  else if (v.dob < yearsBefore(today, DOB_MAX_YEARS)) errors.dob = "Check the year";
  if (!isLocalDate(v.admittedOn)) errors.admittedOn = "Enter the move-in date";
  else if (v.admittedOn > today) errors.admittedOn = "Enter today or an earlier date";
  else if (isLocalDate(v.dob) && v.admittedOn < v.dob) errors.admittedOn = "Move-in can't be before the birth date";
  if (v.homeId === "") errors.homeId = "Pick a home";
  return errors;
}

// A move date (out, or to another home): on or after the current stay's
// move-in, and not after today.
export function moveDateError(date: string, admittedOn: string, today: string): string | null {
  if (!isLocalDate(date)) return "Enter the date";
  if (date > today) return "Enter today or an earlier date";
  if (date < admittedOn) return `Pick ${calendarDate(admittedOn)} or later (their move-in)`;
  return null;
}

export type ContactValues = {
  role: ContactRole;
  name: string;
  organization: string;
  phone: string;
  altPhone: string;
  email: string;
  address: string;
  isEmergency: boolean;
};

const PHONE_PATTERN = /^[\d\s+().\-x]*(ext\.?\s*\d+)?$/i;

const phoneProblem = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > PHONE_MAX) return `Keep it to ${PHONE_MAX} characters or fewer`;
  return PHONE_PATTERN.test(trimmed) && telHref(trimmed) !== null ? null : "Enter a phone number";
};

export function contactErrors(v: ContactValues): Errors<keyof ContactValues> {
  const errors: Errors<keyof ContactValues> = {};
  const name = nameProblem(v.name, "name", CONTACT_NAME_MAX);
  if (name) errors.name = name;
  const org = tooLong(v.organization, ORGANIZATION_MAX);
  if (org) errors.organization = org;
  const phone = phoneProblem(v.phone);
  if (phone) errors.phone = phone;
  const alt = phoneProblem(v.altPhone);
  if (alt) errors.altPhone = alt;
  const email = v.email.trim();
  if (email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter an email address";
  const address = tooLong(v.address, SHORT_TEXT_MAX);
  if (address) errors.address = address;
  return errors;
}

export type FaceSheetValues = {
  preferredName: string;
  room: string;
  dnrStatus: DnrStatus;
  allergyStatus: AllergyStatus;
  allergies: string;
  diet: string;
  mobility: string;
};

export function faceSheetErrors(v: FaceSheetValues): Errors<keyof FaceSheetValues> {
  const errors: Errors<keyof FaceSheetValues> = {};
  const preferred = tooLong(v.preferredName, NAME_MAX);
  if (preferred) errors.preferredName = preferred;
  const room = tooLong(v.room, ROOM_MAX);
  if (room) errors.room = room;
  if (v.allergyStatus === "has_allergies" && v.allergies.trim() === "") errors.allergies = "List the allergies";
  for (const key of ["allergies", "diet", "mobility"] as const) {
    const problem = tooLong(v[key], SHORT_TEXT_MAX);
    if (problem) errors[key] = problem;
  }
  return errors;
}
