// Incident report rules (Step 12a, docs/step-12-phase0-domain-model.md §5.1),
// shared by the server and the UI. Pure: no server imports.
//
// Incident content (narratives, names, categories) never reaches audit
// rows, notifications, errors, logs or scheduler args (§8.9.9): every
// message here is fixed text.

export const NARRATIVE_MAX = 4000;
export const SHORT_MAX = 200;
export const NAME_MAX = 80;
export const PHONE_MAX = 30;
export const LOCATION_TEXT_MAX = 100;
export const FACILITY_MAX = 120;
export const DIAGNOSIS_MAX = 500;
export const CALL_LABEL_MAX = 60;

export const MAX_RESIDENTS_PER_EVENT = 12;
export const MAX_OTHERS = 10;
export const MAX_CATEGORIES = 8;
export const MAX_STATEMENTS = 20;
export const MAX_CALLS = 20;
export const MAX_EXTRA_FIELDS = 20;
export const CLIENT_KEY_MAX = 40;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Found out this long after it happened → a late reason is required.
export const LATE_THRESHOLD_MS = 60 * MINUTE;
// The missing-person check: police by 30 minutes after the search starts.
export const MISSING_POLICE_MS = 30 * MINUTE;
export const BACKDATE_MAX_DAYS = 365;
// Clock skew allowed on "now" times (a phone a little ahead).
export const FUTURE_SLACK_MS = 5 * MINUTE;
// A call can be recorded up to a day after it was made.
export const CALL_BACKDATE_MS = DAY;
// "Reported N days after": sent this long after it was found out.
const LATE_REPORT_MS = DAY;

export type IncidentField =
  | "occurredAt"
  | "discoveredAt"
  | "lateReason"
  | "categories"
  | "location"
  | "whatISaw"
  | "whatIDid"
  | "whatHappened"
  | "actionsTaken"
  | "correctiveMeasures"
  | "treatment"
  | "others"
  | "extraFields"
  | "foundAt"
  | "calledAt";

export type Problem = { field: IncidentField; message: string };

// The timing facts: occurredAt ≤ discoveredAt ≤ now (+ slack), at most a
// year back, and a late reason once it was found out over an hour after it
// happened (required only when `complete`, i.e. at send time and for
// admin edits; drafts may be half-filled).
export function validateFacts(
  facts: { occurredAt: number; discoveredAt: number; lateReason?: string },
  now: number,
  complete: boolean,
): Problem | null {
  if (facts.occurredAt > now + FUTURE_SLACK_MS) {
    return { field: "occurredAt", message: "That time hasn't happened yet" };
  }
  if (facts.occurredAt < now - BACKDATE_MAX_DAYS * DAY) {
    return { field: "occurredAt", message: "Pick a time in the last year" };
  }
  if (facts.discoveredAt < facts.occurredAt) {
    return { field: "discoveredAt", message: "You can't find out before it happened" };
  }
  if (facts.discoveredAt > now + FUTURE_SLACK_MS) {
    return { field: "discoveredAt", message: "That time hasn't happened yet" };
  }
  if ((facts.lateReason?.length ?? 0) > SHORT_MAX) {
    return { field: "lateReason", message: `Keep it to ${SHORT_MAX} characters or fewer` };
  }
  if (complete && facts.discoveredAt - facts.occurredAt > LATE_THRESHOLD_MS && !facts.lateReason?.trim()) {
    return { field: "lateReason", message: "Say why it was found out later" };
  }
  return null;
}

// "Reported 2 days after" when sent over a day after it was found out.
export function lateBy(report: { discoveredAt: number; submittedAt?: number }): string | null {
  if (report.submittedAt === undefined) return null;
  const late = report.submittedAt - report.discoveredAt;
  if (late <= LATE_REPORT_MS) return null;
  const days = Math.floor(late / DAY);
  return days === 1 ? "Reported 1 day after" : `Reported ${days} days after`;
}

type NameParts = { firstName: string; lastName: string; preferredName?: string };

// "J.D.": how other residents appear on a report (invariant 8).
export function initials(resident: NameParts): string {
  const first = (resident.preferredName ?? resident.firstName).trim().charAt(0).toUpperCase();
  const last = resident.lastName.trim().charAt(0).toUpperCase();
  return `${first}.${last}.`;
}

// "Maggie J.": the label on lists. Staff lists say "A former resident"
// unless the resident is current at an active home (§9.1).
export function residentLabel(resident: NameParts): string {
  return `${(resident.preferredName ?? resident.firstName).trim()} ${resident.lastName.trim().charAt(0).toUpperCase()}.`;
}
export const FORMER_RESIDENT = "A former resident";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The name scan (§8.5): candidates whose first, last or preferred name
// (3+ letters) appears as a whole word, any case, in any of the texts.
// Shared by the filing check (12b) and the live hint under each narrative.
export function findNamedResidents<Id>(
  texts: readonly string[],
  candidates: readonly (NameParts & { id: Id })[],
): Id[] {
  const haystack = texts.join("\n");
  const found: Id[] = [];
  for (const candidate of candidates) {
    const names = [candidate.firstName, candidate.lastName, candidate.preferredName ?? ""]
      .map((name) => name.trim())
      .filter((name) => name.length >= 3);
    const hit = names.some((name) => new RegExp(`(^|[^\\p{L}])${escape(name)}($|[^\\p{L}])`, "iu").test(haystack));
    if (hit) found.push(candidate.id);
  }
  return found;
}

// The facts a staff member typed on their own draft (§5.1
// toStaffDraftView). Explicit picks only.
export type StaffFacts = {
  occurredAt: number;
  discoveredAt: number;
  occurredApprox: boolean;
  lateReason: string | null;
  categories: string[];
  flags: { abuseSuspected: boolean; criminalSuspected: boolean };
  location: { chip: string | null; text: string | null };
};

export function toStaffFacts(report: {
  occurredAt: number;
  discoveredAt: number;
  occurredApprox?: true;
  lateReason?: string;
  categories: string[];
  flags: { abuseSuspected?: boolean; criminalSuspected?: boolean };
  location: { chip?: string; text?: string };
}): StaffFacts {
  return {
    occurredAt: report.occurredAt,
    discoveredAt: report.discoveredAt,
    occurredApprox: report.occurredApprox === true,
    lateReason: report.lateReason ?? null,
    categories: [...report.categories],
    flags: {
      abuseSuspected: report.flags.abuseSuspected === true,
      criminalSuspected: report.flags.criminalSuspected === true,
    },
    location: { chip: report.location.chip ?? null, text: report.location.text ?? null },
  };
}

export type StatementStatus = "requested" | "draft" | "submitted" | "discarded";

// One of the caller's own accounts as staff see it.
export type StaffStatementView = {
  statementId: string;
  status: "draft" | "submitted";
  whatISaw: string;
  whatIDid: string;
  submittedAt: number | null;
  isAddendum: boolean;
};

export function toStaffStatementView<S extends string>(statement: {
  _id: S;
  status: "draft" | "submitted";
  whatISaw: string;
  whatIDid: string;
  submittedAt?: number;
  addendumTo?: unknown;
}): StaffStatementView & { statementId: S } {
  return {
    statementId: statement._id,
    status: statement.status,
    whatISaw: statement.whatISaw,
    whatIDid: statement.whatIDid,
    submittedAt: statement.submittedAt ?? null,
    isAddendum: statement.addendumTo !== undefined,
  };
}

// An account an admin asked for, before the author starts it (M7, §10.1):
// the resident label, the date and time, and the home. Never the
// category, the report, other accounts or who else was asked.
export type StaffRequestedView<S> = { statementId: S; residentLabel: string; occurredAt: number; homeName: string };

export function toStaffRequestedView<S>(input: {
  statementId: S;
  residentLabel: string;
  occurredAt: number;
  homeName: string;
}): StaffRequestedView<S> {
  return {
    statementId: input.statementId,
    residentLabel: input.residentLabel,
    occurredAt: input.occurredAt,
    homeName: input.homeName,
  };
}

// How a staff member's account reads in "My reports".
export type StaffStatus = "requested" | "being_written" | "received" | "closed";

export function staffStatusOf(
  statement: { status: "requested" | "draft" | "submitted" },
  report: { status: "draft" | "submitted" | "entered_in_error" | "discarded" },
): StaffStatus {
  if (report.status === "entered_in_error" || report.status === "discarded") return "closed";
  if (statement.status === "requested") return "requested";
  if (statement.status === "draft") return "being_written";
  return "received";
}
