// Resident documents and weights (Step 10b, docs/step-10-phase0-domain-model.md
// §3.4, §3.5, §5.3), shared by the server and the UI. Pure: no server
// imports, so the Next.js app can bundle it (upload pre-checks, download
// filenames, the viewer's allow-listed Blob type).
import { type Checked, fail, isCalendarDate } from "./residentRules";

export const DOCUMENT_TYPES = [
  "assessmentPlan",
  "careAgreement",
  "healthAppraisal",
  "dischargeNotice",
  "dnrOrder",
  "advanceDirective",
  "other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

// The only file types stored or served. The viewer builds its Blob with one
// of these, never with a response's Content-Type (§5.3 threat note).
export const DOCUMENT_CONTENT_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export type DocumentContentType = (typeof DOCUMENT_CONTENT_TYPES)[number];

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const DOCUMENT_TITLE_MAX = 80;
// Per resident, voided included: the Documents tab reads them all (§7.4).
export const MAX_DOCUMENTS = 300;
// The staff face sheet's staff-visible documents (§7.4).
export const MAX_STAFF_DOCUMENTS = 50;

export const VOID_REASONS = ["wrong_file", "wrong_resident", "duplicate", "other"] as const;
export type VoidReason = (typeof VOID_REASONS)[number];

export const FILE_REFUSED = "Use a PDF, JPG or PNG under 15 MB.";

export function isDocumentContentType(value: string | undefined): value is DocumentContentType {
  return (DOCUMENT_CONTENT_TYPES as readonly (string | undefined)[]).includes(value);
}

// The size and type a stored upload must have.
export function checkUpload(file: { size: number; contentType?: string }): Checked<DocumentContentType> {
  if (file.size === 0 || file.size > MAX_FILE_BYTES || !isDocumentContentType(file.contentType)) {
    return fail("file", FILE_REFUSED);
  }
  return { ok: true, value: file.contentType };
}

// Only the signed DNR order is staff-visible by default (resolved, §3.4).
export function defaultStaffCanView(type: DocumentType): boolean {
  return type === "dnrOrder";
}

// The title: required for "other", optional otherwise; never medical detail
// (the form hint says so).
export function cleanTitle(type: DocumentType, title: string | undefined): Checked<string | undefined> {
  const trimmed = title?.trim() ?? "";
  if (trimmed === "") return type === "other" ? fail("title", "Give it a short name") : { ok: true, value: undefined };
  if (trimmed.length > DOCUMENT_TITLE_MAX) return fail("title", `Keep it to ${DOCUMENT_TITLE_MAX} characters or fewer`);
  return { ok: true, value: trimmed };
}

// "Date signed or completed": dob ≤ completedOn ≤ today.
export function validateCompletedOn(completedOn: string, dob: string, today: string): Checked<string> {
  if (!isCalendarDate(completedOn)) return fail("completedOn", "Enter a valid date");
  if (completedOn > today) return fail("completedOn", "The date can't be in the future");
  if (completedOn < dob) return fail("completedOn", "The date is before the date of birth");
  return { ok: true, value: completedOn };
}

const FILE_STEMS: Record<DocumentType, string> = {
  assessmentPlan: "assessment-plan",
  careAgreement: "care-agreement",
  healthAppraisal: "health-care-appraisal",
  dischargeNotice: "discharge-notice",
  dnrOrder: "dnr-order",
  advanceDirective: "advance-directive",
  other: "document",
};

const EXTENSIONS: Record<DocumentContentType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

// The download name, from type and date only: the original file name often
// holds the resident's name, so it isn't stored (§3.4).
export function documentFilename(type: DocumentType, completedOn: string, contentType: DocumentContentType): string {
  return `${FILE_STEMS[type]}-${completedOn}.${EXTENSIONS[contentType]}`;
}

const MAGIC: Record<DocumentContentType, readonly number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47],
};

// True when the file's first bytes match its stored type, so an HTML or SVG
// body stored as a PDF is never served (§5.3 step 4).
export function magicBytesMatch(contentType: DocumentContentType, head: Uint8Array): boolean {
  const magic = MAGIC[contentType];
  return head.length >= magic.length && magic.every((byte, i) => head[i] === byte);
}

// Weights (§3.5).
export const POUNDS_MIN = 50;
export const POUNDS_MAX = 700;

// 50.0–700.0, rounded to 0.1.
export function cleanPounds(pounds: number): Checked<number> {
  if (!Number.isFinite(pounds)) return fail("pounds", "Enter the weight in pounds");
  const rounded = Math.round(pounds * 10) / 10;
  if (rounded < POUNDS_MIN || rounded > POUNDS_MAX) {
    return fail("pounds", `Enter a weight between ${POUNDS_MIN} and ${POUNDS_MAX} pounds`);
  }
  return { ok: true, value: rounded };
}

// first move-in ≤ measuredOn ≤ today.
export function validateMeasuredOn(measuredOn: string, firstAdmittedOn: string, today: string): Checked<string> {
  if (!isCalendarDate(measuredOn)) return fail("measuredOn", "Enter a valid date");
  if (measuredOn > today) return fail("measuredOn", "The date can't be in the future");
  if (measuredOn < firstAdmittedOn) return fail("measuredOn", "The date is before they first moved in");
  return { ok: true, value: measuredOn };
}
