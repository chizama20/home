// Residents (Steps 10a and 10b, docs/step-10-phase0-domain-model.md §5.1,
// §5.2, §5.4).
//
// PHI rules for this file (§10):
// - every resident-scoped query requires the view grant (lib/residentAccess);
// - staff get only the projections in lib/residentRules.ts;
// - audit rows hold ids, field names and statuses, never resident values;
// - error messages are fixed text, never a resident's name or field value.
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getOwned, orgMutation, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError, duplicateResidentError } from "./lib/errors";
import { checkFundingAgencyKey } from "./lib/agencies";
import { localDateString } from "./lib/localTime";
import { nameOfMember } from "./lib/members";
import { assertNoNotesAfter, assertNoNotesForEnteredInError } from "./lib/notesHome";
import { spendMemberLimit } from "./lib/rateLimits";
import { ANNUAL_KINDS, type ResidentComplianceInputs } from "./lib/residentCompliance";
import { MAX_DOCUMENTS, MAX_STAFF_DOCUMENTS } from "./lib/residentDocumentRules";
import {
  checkPageSize,
  getActiveHome,
  getListableHome,
  getVisibleResident,
  hasListRow,
  logAccess,
  requireListGrant,
  requireResidentGrant,
  valueOf,
} from "./lib/residentAccess";
import {
  changedFields,
  cleanAllergies,
  cleanDetails,
  cleanInsuranceTypes,
  cleanMhwinId,
  cleanText,
  displayName,
  MAX_CONTACTS,
  MAX_RESIDENTS_PER_ORG,
  MAX_STAYS,
  NAME_MAX,
  ROOM_MAX,
  SHORT_TEXT_MAX,
  toStaffFaceSheet,
  toStaffListRow,
  validateDob,
  validateStayDates,
} from "./lib/residentRules";
import {
  admissionKindValidator,
  allergyStatusValidator,
  contactRoleValidator,
  dischargeKindValidator,
  dischargeReasonValidator,
  dnrStatusValidator,
  documentContentTypeValidator,
  documentTypeValidator,
  insuranceTypeValidator,
  residentDetailsValidator,
  residentStatusValidator,
  serviceTypeValidator,
  voidReasonValidator,
} from "./lib/residentValidators";

type OrgCtx = QueryCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

const LIST_LIMIT = 200;
// The weights details shows (§3.5); paging older ones is Later.
const DETAIL_WEIGHTS = 24;

const nullableString = v.union(v.string(), v.null());

// The staff list row (lib/residentRules.ts toStaffListRow).
const listRowValidator = v.object({
  residentId: v.id("residents"),
  firstName: v.string(),
  lastName: v.string(),
  preferredName: nullableString,
  dob: v.string(),
  room: nullableString,
  dnrStatus: dnrStatusValidator,
  allergyStatus: allergyStatusValidator,
});

// The staff face sheet (lib/residentRules.ts toStaffFaceSheet).
const faceSheetValidator = v.object({
  residentId: v.id("residents"),
  firstName: v.string(),
  lastName: v.string(),
  preferredName: nullableString,
  dob: v.string(),
  room: nullableString,
  homeId: v.id("homes"),
  homeName: v.string(),
  status: residentStatusValidator,
  dnrStatus: dnrStatusValidator,
  allergyStatus: allergyStatusValidator,
  allergies: nullableString,
  diet: nullableString,
  mobility: nullableString,
  contacts: v.array(
    v.object({
      contactId: v.id("residentContacts"),
      role: contactRoleValidator,
      name: v.string(),
      organization: nullableString,
      phone: nullableString,
      altPhone: nullableString,
      isEmergency: v.boolean(),
    }),
  ),
  // Staff-visible, not voided, newest first (Step 10b). Fetch the file with
  // POST /resident-files; contentType is the allow-listed Blob type.
  documents: v.array(
    v.object({
      documentId: v.id("residentDocuments"),
      type: documentTypeValidator,
      title: nullableString,
      completedOn: v.string(),
      contentType: documentContentTypeValidator,
    }),
  ),
  // More staff-visible documents exist than the sheet returns (the newest
  // MAX_STAFF_DOCUMENTS uploads, always including the newest DNR order).
  documentsTruncated: v.boolean(),
});

// One resident's compliance inputs (§5.4): the UI runs complianceState
// with today in the home's zone. stay (the open stay) and firstAdmission
// (the most recent move_in, the same stay unless they moved between homes)
// are null unless they're current.
const stayInputValidator = v.union(v.object({ admittedOn: v.string(), emergency: v.boolean() }), v.null());
const complianceFields = {
  stay: stayInputValidator,
  firstAdmission: stayInputValidator,
  assessmentPlanOn: nullableString,
  careAgreementOn: nullableString,
  healthAppraisalOn: nullableString,
  lastWeighedOn: nullableString,
};

const registerRowValidator = v.object({
  stayId: v.id("residentStays"),
  residentId: v.id("residents"),
  name: v.string(),
  dob: v.string(),
  admittedOn: v.string(),
  admission: admissionKindValidator,
  dischargedOn: nullableString,
  discharge: v.union(dischargeKindValidator, v.null()),
  dischargeTo: nullableString,
  // For a move to another home of the org: that home ("→ Dixie"), from the
  // closed stay's toHomeId.
  toHomeName: nullableString,
  status: residentStatusValidator,
});

// The home's local date now: "today" for anything dated at that home.
function todayAt(home: Doc<"homes">): string {
  return localDateString(Date.now(), home.timezone);
}

async function readStays(ctx: OrgCtx, residentId: Id<"residents">): Promise<Doc<"residentStays">[]> {
  return await ctx.db
    .query("residentStays")
    .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", residentId))
    .take(MAX_STAYS);
}

// The current stay: the newest, while it has no move-out.
async function openStayOf(ctx: OrgCtx, residentId: Id<"residents">): Promise<Doc<"residentStays">> {
  const newest = await ctx.db
    .query("residentStays")
    .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", residentId))
    .order("desc")
    .first();
  if (newest === null || newest.dischargedOn !== undefined) {
    // Unreachable while invariant 4 holds (a current resident has one open stay).
    throw appError("CONFLICT", "This resident's stay record is inconsistent. Contact support.");
  }
  return newest;
}

function requireStatus(resident: Doc<"residents">, allowed: readonly Doc<"residents">["status"][]): void {
  if (allowed.includes(resident.status)) return;
  const message =
    resident.status === "entered_in_error"
      ? "This record was entered in error."
      : resident.status === "current"
        ? "This resident still lives at a home."
        : "This resident has moved out.";
  throw appError("CONFLICT", message);
}

// The five indexed reads behind a resident's due dates (§5.4): the newest
// active document of each annual type, the newest active weight, and the
// open stay; after a home move (transfer_in), also the stays back to the
// most recent move_in (≤ MAX_STAYS). Nothing is stored, so nothing can
// drift.
async function complianceInputsOf(ctx: OrgCtx, resident: Doc<"residents">): Promise<ResidentComplianceInputs> {
  const latest: Record<(typeof ANNUAL_KINDS)[number], string | null> = {
    assessmentPlan: null,
    careAgreement: null,
    healthAppraisal: null,
  };
  for (const kind of ANNUAL_KINDS) {
    const document = await ctx.db
      .query("residentDocuments")
      .withIndex("by_residentId_and_type_and_voidedAt_and_completedOn", (q) =>
        q.eq("residentId", resident._id).eq("type", kind).eq("voidedAt", undefined),
      )
      .order("desc")
      .first();
    latest[kind] = document?.completedOn ?? null;
  }
  const weight = await ctx.db
    .query("residentWeights")
    .withIndex("by_residentId_and_voidedAt_and_measuredOn", (q) =>
      q.eq("residentId", resident._id).eq("voidedAt", undefined),
    )
    .order("desc")
    .first();
  const newest = await ctx.db
    .query("residentStays")
    .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", resident._id))
    .order("desc")
    .first();
  const open = resident.status === "current" && newest !== null && newest.dischargedOn === undefined ? newest : null;
  let admission = open;
  if (open !== null && open.admission === "transfer_in") {
    const stays = await ctx.db
      .query("residentStays")
      .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", resident._id))
      .order("desc")
      .take(MAX_STAYS);
    admission = stays.find((stay) => stay.admission === "move_in") ?? open;
  }
  const asInput = (stay: Doc<"residentStays"> | null) =>
    stay === null ? null : { admittedOn: stay.admittedOn, emergency: stay.emergency === true };
  return {
    stay: asInput(open),
    firstAdmission: asInput(admission),
    assessmentPlanOn: latest.assessmentPlan,
    careAgreementOn: latest.careAgreement,
    healthAppraisalOn: latest.healthAppraisal,
    lastWeighedOn: weight?.measuredOn ?? null,
  };
}

async function currentResidentsOf(ctx: OrgCtx, homeId: Id<"homes">): Promise<Doc<"residents">[]> {
  return await ctx.db
    .query("residents")
    .withIndex("by_homeId_and_status_and_lastName", (q) => q.eq("homeId", homeId).eq("status", "current"))
    .take(LIST_LIMIT);
}

async function homeName(ctx: OrgCtx, homeId: Id<"homes">, cache: Map<Id<"homes">, string>): Promise<string> {
  const cached = cache.get(homeId);
  if (cached !== undefined) return cached;
  const name = (await ctx.db.get("homes", homeId))?.name ?? "";
  cache.set(homeId, name);
  return name;
}

// ---------------------------------------------------------------------------
// Opening (the view grant, §6)

const OPEN_LIMIT_MESSAGE = "You've opened a lot of records. Wait a few minutes, then try again.";

// Logs opening a home's Residents list or register: once per session per
// home. Staff: active homes; admins: any home of the org, archived included.
// Only a call that writes the list row spends a residentOpen token
// (lib/rateLimits.ts); RATE_LIMITED (retryAfter) when out, with no row.
export const openList = orgMutation({
  args: { homeId: v.id("homes") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const home = await getListableHome(ctx, args.homeId);
    if (!(await hasListRow(ctx, home._id))) {
      await spendMemberLimit(ctx, "residentOpen", ctx.member._id, OPEN_LIMIT_MESSAGE);
      await logAccess(ctx, { kind: "list", homeId: home._id });
    }
    return null;
  },
});

// Logs opening a profile, on every call. Staff: current residents of active
// homes only (else NOT_FOUND). Spends a residentOpen token before the
// access row; RATE_LIMITED (retryAfter) when out, with no row written.
export const openProfile = orgMutation({
  args: { residentId: v.id("residents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { resident } = await getVisibleResident(ctx, args.residentId);
    await spendMemberLimit(ctx, "residentOpen", ctx.member._id, OPEN_LIMIT_MESSAGE);
    await logAccess(ctx, { kind: "profile", homeId: resident.homeId, residentId: resident._id });
    return null;
  },
});

// ---------------------------------------------------------------------------
// Reading

// The home's current residents by last name: the same staff-safe rows for
// every caller. List grant.
export const list = orgQuery({
  args: { homeId: v.id("homes") },
  returns: v.object({ rows: v.array(listRowValidator), truncated: v.boolean() }),
  handler: async (ctx, args) => {
    const home = await getListableHome(ctx, args.homeId);
    await requireListGrant(ctx, home._id);
    const residents = await ctx.db
      .query("residents")
      .withIndex("by_homeId_and_status_and_lastName", (q) => q.eq("homeId", home._id).eq("status", "current"))
      .take(LIST_LIMIT + 1);
    // The index orders by code unit ("de Groot" after "Zane"); people read
    // names alphabetically, case- and accent-insensitive.
    const byName = (a: Doc<"residents">, b: Doc<"residents">) =>
      a.lastName.localeCompare(b.lastName, "en", { sensitivity: "base" }) ||
      a.firstName.localeCompare(b.firstName, "en", { sensitivity: "base" });
    const rows = residents.slice(0, LIST_LIMIT).sort(byName).map(toStaffListRow);
    return { rows, truncated: residents.length > LIST_LIMIT };
  },
});

// The home's register (admins): its stays, newest admission first, active
// or archived home. Entered-in-error records are left out, so a page can be
// short. List grant.
export const register = adminQuery({
  args: { homeId: v.id("homes"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(registerRowValidator),
  handler: async (ctx, args) => {
    checkPageSize(args.paginationOpts.numItems);
    const home = await getListableHome(ctx, args.homeId);
    await requireListGrant(ctx, home._id);
    const result = await ctx.db
      .query("residentStays")
      .withIndex("by_homeId_and_admittedOn", (q) => q.eq("homeId", home._id))
      .order("desc")
      .paginate(args.paginationOpts);
    const homes = new Map<Id<"homes">, string>();
    const page = [];
    for (const stay of result.page) {
      const resident = await ctx.db.get("residents", stay.residentId);
      if (resident === null || resident.status === "entered_in_error") continue;
      const toHomeName = stay.toHomeId === undefined ? null : await homeName(ctx, stay.toHomeId, homes);
      page.push({
        stayId: stay._id,
        residentId: resident._id,
        name: displayName(resident),
        dob: resident.dob,
        admittedOn: stay.admittedOn,
        admission: stay.admission,
        dischargedOn: stay.dischargedOn ?? null,
        discharge: stay.discharge ?? null,
        dischargeTo: stay.dischargeTo ?? null,
        toHomeName,
        status: resident.status,
      });
    }
    return { ...result, page };
  },
});

// The face sheet: the staff projection, used by admins too for the top of
// the profile. Profile grant.
export const faceSheet = orgQuery({
  args: { residentId: v.id("residents") },
  returns: faceSheetValidator,
  handler: async (ctx, args) => {
    const { resident, home } = await getVisibleResident(ctx, args.residentId);
    await requireResidentGrant(ctx, resident._id);
    const contacts = await ctx.db
      .query("residentContacts")
      .withIndex("by_residentId_and_removedAt", (q) => q.eq("residentId", resident._id).eq("removedAt", undefined))
      .take(MAX_CONTACTS);
    // The newest uploads when there are more than the sheet shows.
    const documents = await ctx.db
      .query("residentDocuments")
      .withIndex("by_residentId_and_staffCanView_and_voidedAt", (q) =>
        q.eq("residentId", resident._id).eq("staffCanView", true).eq("voidedAt", undefined),
      )
      .order("desc")
      .take(MAX_STAFF_DOCUMENTS + 1);
    let shown = documents.slice(0, MAX_STAFF_DOCUMENTS);
    // The newest staff-visible DNR order (by date signed) is never cut off:
    // it's what staff need in an emergency.
    const dnrOrders = await ctx.db
      .query("residentDocuments")
      .withIndex("by_residentId_and_type_and_voidedAt_and_completedOn", (q) =>
        q.eq("residentId", resident._id).eq("type", "dnrOrder").eq("voidedAt", undefined),
      )
      .order("desc")
      .take(MAX_DOCUMENTS);
    const dnr = dnrOrders.find((document) => document.staffCanView);
    if (dnr !== undefined && !shown.some((document) => document._id === dnr._id)) {
      shown = [...shown.slice(0, MAX_STAFF_DOCUMENTS - 1), dnr];
    }
    return {
      ...toStaffFaceSheet(resident, home, contacts, shown),
      documentsTruncated: documents.length > MAX_STAFF_DOCUMENTS,
    };
  },
});

// The admin-only record: identifiers, insurance types, identity extras,
// contacts' email and address (merge by contactId with the face sheet),
// every stay, every document (voided ones flagged: the UI shows them under
// More options), the latest 24 weights and the compliance inputs. Profile
// grant.
export const details = adminQuery({
  args: { residentId: v.id("residents") },
  returns: v.object({
    residentId: v.id("residents"),
    mhwinId: nullableString,
    serviceType: v.union(serviceTypeValidator, v.null()),
    insuranceTypes: v.array(insuranceTypeValidator),
    details: residentDetailsValidator,
    // null = the org's default agency (agencySettings.get); "none" = no CMHSP.
    fundingAgencyKey: nullableString,
    contacts: v.array(v.object({ contactId: v.id("residentContacts"), email: nullableString, address: nullableString })),
    stays: v.array(
      v.object({
        stayId: v.id("residentStays"),
        homeId: v.id("homes"),
        homeName: v.string(),
        admittedOn: v.string(),
        admission: admissionKindValidator,
        emergency: v.boolean(),
        dischargedOn: nullableString,
        discharge: v.union(dischargeKindValidator, v.null()),
        dischargeTo: nullableString,
        dischargeReason: v.union(dischargeReasonValidator, v.null()),
      }),
    ),
    // Newest completedOn first.
    documents: v.array(
      v.object({
        documentId: v.id("residentDocuments"),
        type: documentTypeValidator,
        title: nullableString,
        completedOn: v.string(),
        contentType: documentContentTypeValidator,
        size: v.number(),
        staffCanView: v.boolean(),
        uploadedAt: v.number(),
        uploaderName: nullableString,
        replacesId: v.union(v.id("residentDocuments"), v.null()),
        voidedAt: v.union(v.number(), v.null()),
        voidReason: v.union(voidReasonValidator, v.null()),
      }),
    ),
    // Active weights, newest first.
    weights: v.array(v.object({ weightId: v.id("residentWeights"), measuredOn: v.string(), pounds: v.number() })),
    compliance: v.object(complianceFields),
  }),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    await requireResidentGrant(ctx, resident._id);
    const contacts = await ctx.db
      .query("residentContacts")
      .withIndex("by_residentId_and_removedAt", (q) => q.eq("residentId", resident._id).eq("removedAt", undefined))
      .take(MAX_CONTACTS);
    const homes = new Map<Id<"homes">, string>();
    const stays = [];
    for (const stay of await readStays(ctx, resident._id)) {
      stays.push({
        stayId: stay._id,
        homeId: stay.homeId,
        homeName: await homeName(ctx, stay.homeId, homes),
        admittedOn: stay.admittedOn,
        admission: stay.admission,
        emergency: stay.emergency === true,
        dischargedOn: stay.dischargedOn ?? null,
        discharge: stay.discharge ?? null,
        dischargeTo: stay.dischargeTo ?? null,
        dischargeReason: stay.dischargeReason ?? null,
      });
    }
    const uploaders = new Map<Id<"members">, string | null>();
    const documents = [];
    const rows = await ctx.db
      .query("residentDocuments")
      .withIndex("by_residentId_and_type_and_voidedAt_and_completedOn", (q) => q.eq("residentId", resident._id))
      .take(MAX_DOCUMENTS);
    for (const document of rows.sort((a, b) => b.completedOn.localeCompare(a.completedOn))) {
      if (!uploaders.has(document.uploadedBy)) {
        const member = await ctx.db.get("members", document.uploadedBy);
        uploaders.set(document.uploadedBy, member === null ? null : await nameOfMember(ctx, member));
      }
      documents.push({
        documentId: document._id,
        type: document.type,
        title: document.title ?? null,
        completedOn: document.completedOn,
        contentType: document.contentType,
        size: document.size,
        staffCanView: document.staffCanView,
        uploadedAt: document._creationTime,
        uploaderName: uploaders.get(document.uploadedBy) ?? null,
        replacesId: document.replacesId ?? null,
        voidedAt: document.voidedAt ?? null,
        voidReason: document.voidReason ?? null,
      });
    }
    const weights = await ctx.db
      .query("residentWeights")
      .withIndex("by_residentId_and_voidedAt_and_measuredOn", (q) =>
        q.eq("residentId", resident._id).eq("voidedAt", undefined),
      )
      .order("desc")
      .take(DETAIL_WEIGHTS);
    return {
      residentId: resident._id,
      mhwinId: resident.mhwinId ?? null,
      serviceType: resident.serviceType ?? null,
      insuranceTypes: resident.insuranceTypes ?? [],
      details: resident.details ?? {},
      fundingAgencyKey: resident.fundingAgencyKey ?? null,
      contacts: contacts.map((c) => ({ contactId: c._id, email: c.email ?? null, address: c.address ?? null })),
      stays,
      documents,
      weights: weights.map((w) => ({ weightId: w._id, measuredOn: w.measuredOn, pounds: w.pounds })),
      compliance: await complianceInputsOf(ctx, resident),
    };
  },
});

// Every current resident's compliance inputs at a home, for the admin
// list's "2 forms due" badges (merge by residentId). List grant.
export const complianceInputs = adminQuery({
  args: { homeId: v.id("homes") },
  returns: v.array(v.object({ residentId: v.id("residents"), ...complianceFields })),
  handler: async (ctx, args) => {
    const home = await getListableHome(ctx, args.homeId);
    await requireListGrant(ctx, home._id);
    const rows = [];
    for (const resident of await currentResidentsOf(ctx, home._id)) {
      rows.push({ residentId: resident._id, ...(await complianceInputsOf(ctx, resident)) });
    }
    return rows;
  },
});

// The admin Dash's "3 forms due at Merritt": the same inputs with no id and
// no name, ordered by the dates themselves so the order says nothing about
// who. A named exception to the view grant (§7.2 invariant 1): dates
// without identities, for a count. Not logged.
export const dueDatesForHome = adminQuery({
  args: { homeId: v.id("homes") },
  returns: v.array(v.object(complianceFields)),
  handler: async (ctx, args) => {
    const home = await getListableHome(ctx, args.homeId);
    const rows: ResidentComplianceInputs[] = [];
    for (const resident of await currentResidentsOf(ctx, home._id)) rows.push(await complianceInputsOf(ctx, resident));
    const key = (row: ResidentComplianceInputs) =>
      [row.stay?.admittedOn, row.assessmentPlanOn, row.careAgreementOn, row.healthAppraisalOn, row.lastWeighedOn]
        .map((date) => date ?? "")
        .join("|");
    return rows.sort((a, b) => key(a).localeCompare(key(b)));
  },
});

// ---------------------------------------------------------------------------
// Writing (admins)

const optionalText = (value: string | undefined, field: "preferredName" | "room", max: number) =>
  value === undefined ? undefined : valueOf(cleanText(value, field, { max, required: false }));

// Adds a resident at an active home with stay 1 (move_in). A same-person
// match (same DOB and name, any status but entered in error) is a
// "duplicate" CONFLICT unless allowDuplicate.
export const create = adminMutation({
  args: {
    homeId: v.id("homes"),
    firstName: v.string(),
    lastName: v.string(),
    dob: v.string(),
    admittedOn: v.string(),
    preferredName: v.optional(v.string()),
    room: v.optional(v.string()),
    mhwinId: v.optional(v.string()),
    serviceType: v.optional(serviceTypeValidator),
    // Unset = the org's default agency; "none" = no CMHSP.
    fundingAgencyKey: v.optional(v.string()),
    emergency: v.optional(v.boolean()),
    allowDuplicate: v.optional(v.boolean()),
  },
  returns: v.object({ residentId: v.id("residents") }),
  handler: async (ctx, args) => {
    const home = await getActiveHome(ctx, args.homeId);
    const today = todayAt(home);
    const firstName = valueOf(cleanText(args.firstName, "firstName", { max: NAME_MAX, required: true }))!;
    const lastName = valueOf(cleanText(args.lastName, "lastName", { max: NAME_MAX, required: true }))!;
    const dob = valueOf(validateDob(args.dob, today));
    valueOf(validateStayDates({ dob, admittedOn: args.admittedOn, today, previousStays: [] }));
    const preferredName = optionalText(args.preferredName, "preferredName", NAME_MAX);
    const room = optionalText(args.room, "room", ROOM_MAX);
    const mhwinId = args.mhwinId === undefined ? undefined : valueOf(cleanMhwinId(args.mhwinId));
    const fundingAgencyKey =
      args.fundingAgencyKey === undefined ? undefined : await checkFundingAgencyKey(ctx, args.fundingAgencyKey, null);

    if (args.allowDuplicate !== true) {
      const sameDob = await ctx.db
        .query("residents")
        .withIndex("by_orgId_and_dob", (q) => q.eq("orgId", ctx.orgId).eq("dob", dob))
        .take(50);
      const key = (s: string) => s.trim().toLowerCase();
      // Entered-in-error records never count: re-adding the right person
      // after a mistake needs no "Add anyway".
      const match = sameDob.find(
        (r): r is Doc<"residents"> & { status: "current" | "moved_out" } =>
          r.status !== "entered_in_error" && key(r.firstName) === key(firstName) && key(r.lastName) === key(lastName),
      );
      if (match !== undefined) {
        const matchHome = await ctx.db.get("homes", match.homeId);
        throw duplicateResidentError({ residentId: match._id, status: match.status, homeName: matchHome?.name ?? "" });
      }
    }
    const existing = await ctx.db
      .query("residents")
      .withIndex("by_orgId_and_status", (q) => q.eq("orgId", ctx.orgId))
      .take(MAX_RESIDENTS_PER_ORG);
    if (existing.length >= MAX_RESIDENTS_PER_ORG) {
      throw appError("CONFLICT", "This org has reached the maximum number of residents. Contact support.");
    }

    const residentId = await ctx.db.insert("residents", {
      orgId: ctx.orgId,
      homeId: home._id,
      status: "current",
      firstName,
      lastName,
      dob,
      dnrStatus: "not_recorded",
      allergyStatus: "not_recorded",
      createdBy: ctx.member._id,
      updatedAt: Date.now(),
      ...(preferredName === undefined ? {} : { preferredName }),
      ...(room === undefined ? {} : { room }),
      ...(mhwinId === undefined ? {} : { mhwinId }),
      ...(args.serviceType === undefined ? {} : { serviceType: args.serviceType }),
      ...(fundingAgencyKey === undefined ? {} : { fundingAgencyKey }),
    });
    await ctx.db.insert("residentStays", {
      orgId: ctx.orgId,
      residentId,
      homeId: home._id,
      admittedOn: args.admittedOn,
      admission: "move_in",
      createdBy: ctx.member._id,
      ...(args.emergency === true ? { emergency: true as const } : {}),
    });
    await writeAudit(ctx, {
      action: "residents.create",
      table: "residents",
      docId: residentId,
      after: { residentId, homeId: home._id },
    });
    return { residentId };
  },
});

const FACE_SHEET_KEYS = [
  "firstName",
  "lastName",
  "preferredName",
  "dob",
  "room",
  "dnrStatus",
  "allergyStatus",
  "allergies",
  "diet",
  "mobility",
] as const;

// Edits the face sheet of a current or moved-out resident. Omitted fields
// stay; null clears. No change → no write.
export const updateFaceSheet = adminMutation({
  args: {
    residentId: v.id("residents"),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    preferredName: v.optional(nullableString),
    dob: v.optional(v.string()),
    room: v.optional(nullableString),
    dnrStatus: v.optional(dnrStatusValidator),
    allergyStatus: v.optional(allergyStatusValidator),
    allergies: v.optional(nullableString),
    diet: v.optional(nullableString),
    mobility: v.optional(nullableString),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    requireStatus(resident, ["current", "moved_out"]);
    const next: Partial<Doc<"residents">> = {};
    const text = (value: string | null, field: "firstName" | "lastName" | "preferredName" | "room" | "diet" | "mobility", max: number, required: boolean) =>
      value === null ? undefined : valueOf(cleanText(value, field, { max, required }));
    if (args.firstName !== undefined) next.firstName = text(args.firstName, "firstName", NAME_MAX, true);
    if (args.lastName !== undefined) next.lastName = text(args.lastName, "lastName", NAME_MAX, true);
    if (args.preferredName !== undefined) next.preferredName = text(args.preferredName, "preferredName", NAME_MAX, false);
    if (args.room !== undefined) next.room = text(args.room, "room", ROOM_MAX, false);
    if (args.diet !== undefined) next.diet = text(args.diet, "diet", SHORT_TEXT_MAX, false);
    if (args.mobility !== undefined) next.mobility = text(args.mobility, "mobility", SHORT_TEXT_MAX, false);
    if (args.dnrStatus !== undefined) next.dnrStatus = args.dnrStatus;
    if (args.dob !== undefined) {
      const home = await getOwned(ctx, "homes", resident.homeId);
      const dob = valueOf(validateDob(args.dob, todayAt(home)));
      const first = (await readStays(ctx, resident._id))[0];
      if (first !== undefined && dob > first.admittedOn) {
        throw appError("VALIDATION", "The date of birth is after the first move-in date", "dob");
      }
      next.dob = dob;
    }
    if (args.allergyStatus !== undefined || args.allergies !== undefined) {
      const allergies = valueOf(
        cleanAllergies(
          args.allergyStatus ?? resident.allergyStatus,
          args.allergies === undefined ? resident.allergies : (args.allergies ?? undefined),
        ),
      );
      next.allergyStatus = allergies.allergyStatus;
      next.allergies = allergies.allergies;
    }
    const changed = changedFields(resident, next, FACE_SHEET_KEYS);
    if (changed.length === 0) return null;
    const patch: Partial<Doc<"residents">> = { updatedAt: Date.now() };
    for (const key of changed) Object.assign(patch, { [key]: next[key] });
    await ctx.db.patch("residents", resident._id, patch);
    await writeAudit(ctx, {
      action: "residents.updateFaceSheet",
      table: "residents",
      docId: resident._id,
      after: { residentId: resident._id, changed },
    });
    return null;
  },
});

const DETAIL_KEYS = ["mhwinId", "serviceType", "insuranceTypes", "details", "fundingAgencyKey"] as const;

// Edits the admin-only fields. Omitted fields stay; null clears.
export const updateDetails = adminMutation({
  args: {
    residentId: v.id("residents"),
    mhwinId: v.optional(nullableString),
    serviceType: v.optional(v.union(serviceTypeValidator, v.null())),
    insuranceTypes: v.optional(v.union(v.array(insuranceTypeValidator), v.null())),
    details: v.optional(v.union(residentDetailsValidator, v.null())),
    // null = back to the org's default agency; "none" = no CMHSP.
    fundingAgencyKey: v.optional(v.union(v.string(), v.null())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    requireStatus(resident, ["current", "moved_out"]);
    const next: Partial<Doc<"residents">> = {};
    if (args.mhwinId !== undefined) next.mhwinId = args.mhwinId === null ? undefined : valueOf(cleanMhwinId(args.mhwinId));
    if (args.serviceType !== undefined) next.serviceType = args.serviceType ?? undefined;
    if (args.insuranceTypes !== undefined) {
      const types = args.insuranceTypes === null ? [] : valueOf(cleanInsuranceTypes(args.insuranceTypes));
      next.insuranceTypes = types.length === 0 ? undefined : types;
    }
    if (args.details !== undefined) {
      const cleaned = args.details === null ? {} : valueOf(cleanDetails(args.details));
      next.details = Object.keys(cleaned).length === 0 ? undefined : cleaned;
    }
    if (args.fundingAgencyKey !== undefined) {
      next.fundingAgencyKey =
        args.fundingAgencyKey === null ? undefined : await checkFundingAgencyKey(ctx, args.fundingAgencyKey, resident);
    }
    const changed = changedFields(resident, next, DETAIL_KEYS);
    if (changed.length === 0) return null;
    const patch: Partial<Doc<"residents">> = { updatedAt: Date.now() };
    for (const key of changed) Object.assign(patch, { [key]: next[key] });
    await ctx.db.patch("residents", resident._id, patch);
    await writeAudit(ctx, {
      action: "residents.updateDetails",
      table: "residents",
      docId: resident._id,
      after: { residentId: resident._id, changed },
    });
    return null;
  },
});

// Moves a current resident out: closes the open stay (dates in their home's
// zone) and marks them moved out.
export const moveOut = adminMutation({
  args: {
    residentId: v.id("residents"),
    dischargedOn: v.string(),
    dischargeTo: v.optional(v.string()),
    dischargeReason: v.optional(dischargeReasonValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    requireStatus(resident, ["current"]);
    const home = await getOwned(ctx, "homes", resident.homeId);
    const stay = await openStayOf(ctx, resident._id);
    valueOf(
      validateStayDates({
        dob: resident.dob,
        admittedOn: stay.admittedOn,
        dischargedOn: args.dischargedOn,
        today: todayAt(home),
        previousStays: [],
      }),
    );
    await assertNoNotesAfter(ctx, resident._id, args.dischargedOn);
    const dischargeTo =
      args.dischargeTo === undefined
        ? undefined
        : valueOf(cleanText(args.dischargeTo, "dischargeTo", { max: SHORT_TEXT_MAX, required: false }));
    await ctx.db.patch("residentStays", stay._id, {
      dischargedOn: args.dischargedOn,
      discharge: "moved_out",
      dischargeTo,
      dischargeReason: args.dischargeReason,
      closedBy: ctx.member._id,
    });
    await ctx.db.patch("residents", resident._id, { status: "moved_out", updatedAt: Date.now() });
    await writeAudit(ctx, {
      action: "residents.moveOut",
      table: "residents",
      docId: resident._id,
      before: { status: "current" },
      after: { residentId: resident._id, stayId: stay._id, status: "moved_out" },
    });
    return null;
  },
});

// "Move back in": a moved-out resident gets a new stay at an active home,
// on or after their last move-out.
export const moveIn = adminMutation({
  args: {
    residentId: v.id("residents"),
    homeId: v.id("homes"),
    admittedOn: v.string(),
    emergency: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    requireStatus(resident, ["moved_out"]);
    const home = await getActiveHome(ctx, args.homeId);
    const stays = await readStays(ctx, resident._id);
    if (stays.length >= MAX_STAYS) throw appError("CONFLICT", "This resident has too many stays. Contact support.");
    valueOf(
      validateStayDates({ dob: resident.dob, admittedOn: args.admittedOn, today: todayAt(home), previousStays: stays }),
    );
    const stayId = await ctx.db.insert("residentStays", {
      orgId: ctx.orgId,
      residentId: resident._id,
      homeId: home._id,
      admittedOn: args.admittedOn,
      admission: "move_in",
      createdBy: ctx.member._id,
      ...(args.emergency === true ? { emergency: true as const } : {}),
    });
    await ctx.db.patch("residents", resident._id, { status: "current", homeId: home._id, updatedAt: Date.now() });
    await writeAudit(ctx, {
      action: "residents.moveIn",
      table: "residents",
      docId: resident._id,
      before: { status: "moved_out" },
      after: { residentId: resident._id, stayId, homeId: home._id, status: "current" },
    });
    return null;
  },
});

// Moves a current resident to another active home of the org: the open stay
// closes (transfer_out) and a new one opens (transfer_in) on movedOn, a date
// between the open stay's move-in and today in the new home's zone.
export const moveToHome = adminMutation({
  args: { residentId: v.id("residents"), homeId: v.id("homes"), movedOn: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    requireStatus(resident, ["current"]);
    const home = await getActiveHome(ctx, args.homeId);
    if (home._id === resident.homeId) throw appError("VALIDATION", "They already live at this home", "homeId");
    const stays = await readStays(ctx, resident._id);
    if (stays.length >= MAX_STAYS) throw appError("CONFLICT", "This resident has too many stays. Contact support.");
    const open = await openStayOf(ctx, resident._id);
    const today = todayAt(home);
    valueOf(
      validateStayDates({
        dob: resident.dob,
        admittedOn: open.admittedOn,
        dischargedOn: args.movedOn,
        today,
        previousStays: [],
      }),
      "movedOn",
    );
    await ctx.db.patch("residentStays", open._id, {
      dischargedOn: args.movedOn,
      discharge: "transfer_out",
      toHomeId: home._id,
      closedBy: ctx.member._id,
    });
    const stayId = await ctx.db.insert("residentStays", {
      orgId: ctx.orgId,
      residentId: resident._id,
      homeId: home._id,
      admittedOn: args.movedOn,
      admission: "transfer_in",
      createdBy: ctx.member._id,
    });
    await ctx.db.patch("residents", resident._id, { homeId: home._id, updatedAt: Date.now() });
    await writeAudit(ctx, {
      action: "residents.moveToHome",
      table: "residents",
      docId: resident._id,
      after: { residentId: resident._id, stayId, fromHomeId: resident.homeId, toHomeId: home._id },
    });
    return null;
  },
});

// Wrong person or duplicate: a record with one stay, no documents and no
// weights (voided ones count: they were attached) becomes entered_in_error
// (terminal; hidden from lists, registers and staff).
export const markEnteredInError = adminMutation({
  args: { residentId: v.id("residents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const resident = await getOwned(ctx, "residents", args.residentId);
    requireStatus(resident, ["current", "moved_out"]);
    const stays = await ctx.db
      .query("residentStays")
      .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", resident._id))
      .take(2);
    const document = await ctx.db
      .query("residentDocuments")
      .withIndex("by_residentId_and_type_and_voidedAt_and_completedOn", (q) => q.eq("residentId", resident._id))
      .first();
    const weight = await ctx.db
      .query("residentWeights")
      .withIndex("by_residentId_and_voidedAt_and_measuredOn", (q) => q.eq("residentId", resident._id))
      .first();
    if (stays.length !== 1 || document !== null || weight !== null) {
      throw appError("CONFLICT", "This resident has records. Move them out instead.");
    }
    await assertNoNotesForEnteredInError(ctx, resident._id);
    const [stay] = stays;
    // Closed on its admission date with no discharge kind on purpose: nobody
    // moved out; the record was never real. The register hides it.
    if (stay.dischargedOn === undefined) {
      await ctx.db.patch("residentStays", stay._id, { dischargedOn: stay.admittedOn, closedBy: ctx.member._id });
    }
    await ctx.db.patch("residents", resident._id, { status: "entered_in_error", updatedAt: Date.now() });
    await writeAudit(ctx, {
      action: "residents.markEnteredInError",
      table: "residents",
      docId: resident._id,
      before: { status: resident.status },
      after: { residentId: resident._id, status: "entered_in_error" },
    });
    return null;
  },
});
