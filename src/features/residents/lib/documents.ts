import { addYears } from "../../../../convex/lib/residentCompliance";
import {
  DOCUMENT_TITLE_MAX,
  DOCUMENT_TYPES,
  FILE_REFUSED,
  isDocumentContentType,
  MAX_FILE_BYTES,
  type DocumentContentType,
  type DocumentType,
  type VoidReason,
} from "../../../../convex/lib/residentDocumentRules";
import { calendarDate } from "./resident-copy";

export { documentFilename } from "../../../../convex/lib/residentDocumentRules";

// Words and pure rules for resident documents (Step 10b, spec §3.4, §5.3).
// Limits and the type allow-list come from convex/lib/residentDocumentRules
// so the upload pre-check and the server can't drift.

export { DOCUMENT_TITLE_MAX, DOCUMENT_TYPES, MAX_FILE_BYTES };

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  assessmentPlan: "Assessment plan",
  careAgreement: "Resident care agreement",
  healthAppraisal: "Health care appraisal",
  dischargeNotice: "Discharge notice",
  dnrOrder: "DNR order",
  advanceDirective: "Advance directive",
  other: "Other document",
};

// In a sentence: "Downloaded the care agreement".
export const documentNoun = (type: DocumentType) =>
  type === "other" ? "a document" : `the ${DOCUMENT_TYPE_LABELS[type].toLowerCase()}`;

export const VOID_REASON_LABELS: Record<VoidReason, string> = {
  wrong_file: "Wrong file",
  wrong_resident: "Wrong resident",
  duplicate: "Duplicate",
  other: "Other",
};

// Types with a yearly due date (the checklist's annual forms).
const ANNUAL: readonly DocumentType[] = ["assessmentPlan", "careAgreement", "healthAppraisal"];

type DocumentFacts = { type: DocumentType; title: string | null; completedOn: string };

// The name on a row: the admin's title, or the type.
export const documentName = (doc: Pick<DocumentFacts, "type" | "title">) => doc.title || DOCUMENT_TYPE_LABELS[doc.type];

// "Signed Dec 1, 2026 · Next due Dec 1, 2027" (annual forms only).
export function documentDates(doc: Pick<DocumentFacts, "type" | "completedOn">): string {
  const signed = `Signed ${calendarDate(doc.completedOn)}`;
  return ANNUAL.includes(doc.type) ? `${signed} · Next due ${calendarDate(addYears(doc.completedOn, 1))}` : signed;
}

// After a save: "Added. Next due Dec 1, 2027." or "Added."
export function addedText(type: DocumentType, completedOn: string): string {
  return ANNUAL.includes(type) ? `Added. Next due ${calendarDate(addYears(completedOn, 1))}.` : "Added.";
}

// The upload pre-check (feedback only; the server checks the stored file
// and its bytes). The file's own type, never its name, decides.
export function fileProblem(file: { size: number; type: string }): string | null {
  if (file.size === 0 || file.size > MAX_FILE_BYTES || !isDocumentContentType(file.type)) return FILE_REFUSED;
  return null;
}

// "2.4 MB", "830 KB".
export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

type ListedDocument = DocumentFacts & {
  documentId: string;
  voidedAt: number | null;
};

// The Documents tab: per type in the spec's order, the newest active one
// first ("current"), older active ones ("earlier", e.g. a newer version
// kept the old), and removed ones apart. Input is newest completedOn first.
export function groupDocuments<D extends ListedDocument>(docs: readonly D[]) {
  const groups: { type: DocumentType; current: D[]; earlier: D[] }[] = [];
  for (const type of DOCUMENT_TYPES) {
    const active = docs.filter((d) => d.type === type && d.voidedAt === null);
    if (active.length === 0) continue;
    // "other" documents are each their own thing: none is "earlier".
    groups.push(type === "other" ? { type, current: active, earlier: [] } : { type, current: active.slice(0, 1), earlier: active.slice(1) });
  }
  return { groups, removed: docs.filter((d) => d.voidedAt !== null) };
}

// The staff-visible DNR order behind "DNR · See order", or null.
export function dnrOrder<D extends { type: DocumentType }>(docs: readonly D[]): D | null {
  return docs.find((d) => d.type === "dnrOrder") ?? null;
}

// ---- Fetching a file (POST /resident-files, spec §5.3) ----

export type FileDisposition = "inline" | "attachment";

// A refused fetch: an HTTP status (empty body, no detail) or no answer.
export type FileFailure = number | "network";

// The viewer's words for a refused fetch. 415: the stored bytes don't
// match their type, so admins are told to replace it.
export function fileFetchError(failure: FileFailure, isAdmin: boolean): string {
  if (failure === "network") return "Couldn't reach the server. Check your connection and try again.";
  if (failure === 401) return "Your session has ended. Sign in again.";
  if (failure === 415) return isAdmin ? "This file is damaged. Upload it again." : "This document can't be opened.";
  if (failure === 429) return "Too many files opened. Try again in a few minutes.";
  return "This document can't be opened.";
}

// The Blob is always built with the document row's allow-listed type,
// never the response's Content-Type (spec §5.3 threat note).
export function safeBlob(bytes: ArrayBuffer, contentType: string): Blob {
  if (!isDocumentContentType(contentType)) throw new Error("Refused content type");
  return new Blob([bytes], { type: contentType });
}

export type FetchFileInput = {
  siteUrl: string;
  orgId: string;
  documentId: string;
  disposition: FileDisposition;
  contentType: DocumentContentType;
  // The current token, and one forced refresh (Convex Auth's
  // fetchAccessToken with forceRefreshToken).
  getToken: () => Promise<string | null>;
  refreshToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
};

// One file, as a Blob of its allow-listed type. A 401 or a network error on
// the first try forces a token refresh and tries once more (the 1-hour JWT
// can expire between opening the profile and tapping). Never cached.
export async function fetchResidentFile(
  input: FetchFileInput,
): Promise<{ ok: true; blob: Blob } | { ok: false; failure: FileFailure }> {
  const doFetch = input.fetchImpl ?? fetch;
  const attempt = async (token: string | null): Promise<Response | "network"> => {
    if (token === null) return new Response(null, { status: 401 });
    try {
      return await doFetch(`${input.siteUrl.replace(/\/$/, "")}/resident-files`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ orgId: input.orgId, documentId: input.documentId, disposition: input.disposition }),
      });
    } catch {
      return "network";
    }
  };

  let response = await attempt(await input.getToken());
  if (response === "network" || response.status === 401) {
    response = await attempt(await input.refreshToken());
  }
  if (response === "network") return { ok: false, failure: "network" };
  if (!response.ok) return { ok: false, failure: response.status };
  return { ok: true, blob: safeBlob(await response.arrayBuffer(), input.contentType) };
}

export type { DocumentContentType, DocumentType, VoidReason };
