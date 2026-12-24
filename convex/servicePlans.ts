// Service plans (Step 11a, docs/step-11-phase0-domain-model.md §4.3, §5.2,
// §6.4): one row per effective-dated version of a resident's plan. The
// form comes from the resident's funding agency (Agency.noteFormKey), then
// the org default agency's. Plan changes start tomorrow; a resident's first
// plan may start back to their current stay's move-in.
//
// PHI rules for this file (§8.3): reads require the resident's view grant
// (lib/residentAccess); staff get the staff-safe projection only; audit
// rows hold ids, statuses, form key@version and counts; error messages and
// ConvexError.data are fixed text and warning kinds, never resident data.
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { adminMutation, adminQuery, getOwned, orgQuery } from "./lib/access";
import { getAgencies } from "./lib/agencies";
import { effectiveAgency } from "./lib/agencyPresets";
import { writeAudit } from "./lib/audit";
import { appError, type NoteWarning, warningsError } from "./lib/errors";
import { addLocalDays, isLocalDate, localDateString } from "./lib/localTime";
import { memberName } from "./lib/members";
import { formKeyOf, getForm, latestVersion, type NoteForm } from "./lib/noteForms";
import { getNoteSettings, noteFeature } from "./lib/noteSettings";
import {
  formRefValidator,
  noteColumnValidator,
  planAuthorizedValidator,
  planObjectiveValidator,
  planStatusValidator,
  planWarningKindValidator,
} from "./lib/noteValidators";
import { carryToForm, checkPlanFields, MAX_PLAN_VERSIONS, type PlanFields, type PlanFieldsInput } from "./lib/planRules";
import { getVisibleResident, requireResidentGrant } from "./lib/residentAccess";
import { serviceTypeValidator } from "./lib/residentValidators";

type OrgCtx = QueryCtx & { orgId: Id<"orgs">; member: Doc<"members"> };
type OrgMutationCtx = MutationCtx & { orgId: Id<"orgs">; member: Doc<"members"> };

// The active version in force on `date`, or null.
async function versionOn(ctx: QueryCtx, residentId: Id<"residents">, date: string): Promise<Doc<"servicePlans"> | null> {
  return await ctx.db
    .query("servicePlans")
    .withIndex("by_residentId_and_status_and_effectiveFrom", (q) =>
      q.eq("residentId", residentId).eq("status", "active").lte("effectiveFrom", date),
    )
    .order("desc")
    .first();
}

// The resident's open stay (current residents have exactly one).
async function openStayOf(ctx: QueryCtx, residentId: Id<"residents">): Promise<Doc<"residentStays">> {
  const stay = await ctx.db
    .query("residentStays")
    .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", residentId))
    .order("desc")
    .first();
  if (stay === null || stay.dischargedOn !== undefined) throw appError("CONFLICT", "This resident doesn't live here now.");
  return stay;
}

// A current resident of the org and their home, for the plan mutations.
async function currentResident(ctx: OrgCtx, residentId: Id<"residents">) {
  const resident = await getOwned(ctx, "residents", residentId);
  if (resident.status !== "current") throw appError("CONFLICT", "Plans are only for current residents.");
  const home = await getOwned(ctx, "homes", resident.homeId);
  return { resident, home, today: localDateString(Date.now(), home.timezone) };
}

const formSummary = (form: NoteForm) => ({
  key: form.key,
  version: form.version,
  name: form.name,
  revisionLabel: form.revisionLabel,
});

// The note form a new plan defaults to: the resident's agency's, else the
// default agency's, at its latest version. Also the agency's own form key
// for the payer check.
async function defaultFormFor(ctx: OrgCtx, resident: Doc<"residents">) {
  const agencies = await getAgencies(ctx);
  const agency = effectiveAgency(resident, agencies);
  const fallback = agencies.agencies.find((a) => a.key === agencies.defaultAgencyKey) ?? null;
  const agencyFormKey = agency?.noteFormKey === undefined ? null : formKeyOf(agency.noteFormKey);
  const key = agencyFormKey ?? (fallback?.noteFormKey === undefined ? null : formKeyOf(fallback.noteFormKey));
  const version = key === null ? null : latestVersion(key);
  return {
    agency,
    agencyFormKey,
    form: key === null || version === null ? null : getForm({ key, version }),
  };
}

// Inserts a version on `effectiveFrom`, withdrawing an unused active
// version on the same date (a used one is CONFLICT). Capped at
// MAX_PLAN_VERSIONS per resident.
async function insertVersion(
  ctx: OrgMutationCtx,
  residentId: Id<"residents">,
  effectiveFrom: string,
  fields: { notesOff: true } | ({ form: NoteForm } & PlanFields),
): Promise<{ planVersionId: Id<"servicePlans">; withdrawnId: Id<"servicePlans"> | null }> {
  const all = await ctx.db
    .query("servicePlans")
    .withIndex("by_residentId_and_status_and_effectiveFrom", (q) => q.eq("residentId", residentId))
    .take(MAX_PLAN_VERSIONS);
  if (all.length >= MAX_PLAN_VERSIONS) throw appError("CONFLICT", "This plan has too many versions. Contact support.");
  const sameDate = all.find((plan) => plan.status === "active" && plan.effectiveFrom === effectiveFrom) ?? null;
  if (sameDate !== null) {
    if (sameDate.usedAt !== undefined) {
      throw appError("CONFLICT", "Notes already use the plan from that date. Pick a later date.", "effectiveFrom");
    }
    await ctx.db.patch("servicePlans", sameDate._id, { status: "withdrawn" });
  }
  const base = { orgId: ctx.orgId, residentId, status: "active" as const, effectiveFrom, createdBy: ctx.member._id };
  const planVersionId =
    "notesOff" in fields
      ? await ctx.db.insert("servicePlans", { ...base, notesOff: true, goals: [], authorized: [], objectives: [] })
      : await ctx.db.insert("servicePlans", {
          ...base,
          form: { source: "built_in", key: fields.form.key, version: fields.form.version },
          ...(fields.program === undefined ? {} : { program: fields.program }),
          ...(fields.crspName === undefined ? {} : { crspName: fields.crspName }),
          ...(fields.scCmName === undefined ? {} : { scCmName: fields.scCmName }),
          goals: fields.goals,
          authorized: fields.authorized,
          objectives: fields.objectives,
        });
  return { planVersionId, withdrawnId: sameDate?._id ?? null };
}

// effectiveFrom for a new version: tomorrow by default and for every later
// version; a resident's first plan may start back to the current stay's
// move-in date.
async function startDate(
  ctx: OrgCtx,
  residentId: Id<"residents">,
  today: string,
  requested: string | undefined,
): Promise<string> {
  const tomorrow = addLocalDays(today, 1);
  const date = requested ?? tomorrow;
  if (!isLocalDate(date)) throw appError("VALIDATION", "Enter a valid date", "effectiveFrom");
  const existing = await ctx.db
    .query("servicePlans")
    .withIndex("by_residentId_and_status_and_effectiveFrom", (q) => q.eq("residentId", residentId).eq("status", "active"))
    .first();
  if (existing === null) {
    const stay = await openStayOf(ctx, residentId);
    if (date < stay.admittedOn) throw appError("VALIDATION", "Start on or after their move-in date", "effectiveFrom");
  } else if (date < tomorrow) {
    throw appError("VALIDATION", "Plan changes start tomorrow or later", "effectiveFrom");
  }
  return date;
}

const versionValidator = v.object({
  planVersionId: v.id("servicePlans"),
  status: planStatusValidator,
  effectiveFrom: v.string(),
  notesOff: v.boolean(),
  form: v.union(
    v.object({ key: v.string(), version: v.number(), name: v.string(), revisionLabel: v.union(v.string(), v.null()) }),
    v.null(),
  ),
  // A newer version of this version's form ("A newer DWIHN form is
  // available" → upgradeForm).
  newerFormVersion: v.union(v.number(), v.null()),
  program: v.union(serviceTypeValidator, v.null()),
  crspName: v.union(v.string(), v.null()),
  scCmName: v.union(v.string(), v.null()),
  goals: v.array(v.string()),
  authorized: v.array(planAuthorizedValidator),
  objectives: v.array(planObjectiveValidator),
  confirmedAt: v.union(v.number(), v.null()),
  confirmedByName: v.union(v.string(), v.null()),
  // Set once a note binds it: then immutable and not withdrawable.
  usedAt: v.union(v.number(), v.null()),
  createdAt: v.number(),
  createdByName: v.union(v.string(), v.null()),
});

// The Plan tab (admins): every version, newest first, and the wizard's
// defaults. Requires the resident's profile grant.
export const forResident = adminQuery({
  args: { residentId: v.id("residents") },
  returns: v.object({
    versions: v.array(versionValidator),
    wizard: v.object({
      // The form a new plan defaults to, or null (pick one).
      defaultForm: v.union(v.object({ key: v.string(), version: v.number() }), v.null()),
      // The funding agency's own form key (the payer check), or null.
      agencyFormKey: v.union(v.string(), v.null()),
      // The funding agency's short name, or null for "none".
      agencyName: v.union(v.string(), v.null()),
      program: v.union(serviceTypeValidator, v.null()),
      // No active version yet: the start may go back to admittedOn.
      firstPlan: v.boolean(),
      admittedOn: v.union(v.string(), v.null()),
      // Unset counts as yes (docs/step-12-phase0-domain-model.md §3.2).
      specializedResidential: v.boolean(),
      timezone: v.string(),
    }),
  }),
  handler: async (ctx, args) => {
    const { resident, home } = await getVisibleResident(ctx, args.residentId);
    await requireResidentGrant(ctx, resident._id);
    const rows = await ctx.db
      .query("servicePlans")
      .withIndex("by_residentId_and_status_and_effectiveFrom", (q) => q.eq("residentId", resident._id))
      .take(MAX_PLAN_VERSIONS);
    rows.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b._creationTime - a._creationTime);
    const names = new Map<Id<"members">, string | null>();
    const nameOf = async (memberId: Id<"members"> | undefined) => {
      if (memberId === undefined) return null;
      if (!names.has(memberId)) names.set(memberId, await memberName(ctx, memberId));
      return names.get(memberId) ?? null;
    };
    const versions = [];
    for (const row of rows) {
      const form = row.form === undefined ? null : getForm(row.form);
      const latest = form === null ? null : latestVersion(form.key);
      versions.push({
        planVersionId: row._id,
        status: row.status,
        effectiveFrom: row.effectiveFrom,
        notesOff: row.notesOff === true,
        form: form === null ? null : formSummary(form),
        newerFormVersion: form !== null && latest !== null && latest > form.version ? latest : null,
        program: row.program ?? null,
        crspName: row.crspName ?? null,
        scCmName: row.scCmName ?? null,
        goals: row.goals,
        authorized: row.authorized,
        objectives: row.objectives,
        confirmedAt: row.confirmedAt ?? null,
        confirmedByName: await nameOf(row.confirmedBy),
        usedAt: row.usedAt ?? null,
        createdAt: row._creationTime,
        createdByName: await nameOf(row.createdBy),
      });
    }
    const defaults = await defaultFormFor(ctx, resident);
    const stay =
      resident.status === "current"
        ? await ctx.db
            .query("residentStays")
            .withIndex("by_residentId_and_admittedOn", (q) => q.eq("residentId", resident._id))
            .order("desc")
            .first()
        : null;
    return {
      versions,
      wizard: {
        defaultForm: defaults.form === null ? null : { key: defaults.form.key, version: defaults.form.version },
        agencyFormKey: defaults.agencyFormKey,
        agencyName: defaults.agency?.shortName ?? null,
        program: resident.serviceType ?? null,
        firstPlan: !rows.some((row) => row.status === "active"),
        admittedOn: stay?.admittedOn ?? null,
        specializedResidential: home.specializedResidential !== false,
        timezone: home.timezone,
      },
    };
  },
});

// The staff-safe plan for one date (§5.2): goals and objectives with the
// form's labels. Never program, CRSP or SC/CM names; authorized minutes
// only for admins or with staffSeeAuthorized. Requires the profile grant
// (Step 11b adds notes_view).
export const current = orgQuery({
  args: { residentId: v.id("residents"), date: v.string() },
  returns: v.object({
    state: v.union(v.literal("active"), v.literal("notesOff"), v.literal("none")),
    form: v.union(
      v.object({
        key: v.string(),
        version: v.number(),
        name: v.string(),
        columnLabels: v.object({ AM: v.string(), PM: v.string(), MN: v.string() }),
      }),
      v.null(),
    ),
    goals: v.array(v.string()),
    objectives: v.array(
      v.object({
        code: v.string(),
        service: v.string(),
        label: v.string(),
        helper: v.union(v.string(), v.null()),
        description: v.string(),
        columns: v.array(noteColumnValidator),
        typicalMinutes: v.union(v.number(), v.null()),
      }),
    ),
    authorized: v.union(v.array(planAuthorizedValidator), v.null()),
  }),
  handler: async (ctx, args) => {
    const { resident } = await getVisibleResident(ctx, args.residentId);
    await requireResidentGrant(ctx, resident._id);
    if (!isLocalDate(args.date)) throw appError("VALIDATION", "Enter a valid date", "date");
    const plan = await versionOn(ctx, resident._id, args.date);
    const form = plan?.form === undefined ? null : getForm(plan.form);
    if (plan === null || plan.notesOff === true || form === null) {
      return { state: plan?.notesOff === true ? ("notesOff" as const) : ("none" as const), form: null, goals: [], objectives: [], authorized: null };
    }
    const { values } = await getNoteSettings(ctx);
    const seeAuthorized = ctx.member.role === "admin" || values.staffSeeAuthorized;
    return {
      state: "active" as const,
      form: { key: form.key, version: form.version, name: form.name, columnLabels: form.columnLabels },
      goals: plan.goals,
      objectives: plan.objectives.flatMap((objective) => {
        const definition = form.objectives.find((o) => o.code === objective.code);
        return definition === undefined
          ? []
          : [
              {
                code: objective.code,
                service: definition.service,
                label: definition.label,
                helper: definition.helper,
                description: objective.description,
                columns: objective.columns,
                typicalMinutes: objective.typicalMinutes ?? null,
              },
            ];
      }),
      authorized: seeAuthorized ? plan.authorized : null,
    };
  },
});

const planInputArgs = {
  program: v.optional(serviceTypeValidator),
  crspName: v.optional(v.string()),
  scCmName: v.optional(v.string()),
  goals: v.array(v.string()),
  authorized: v.array(planAuthorizedValidator),
  objectives: v.array(planObjectiveValidator),
};

// The wizard's save. `form` defaults from the funding agency. Soft
// warnings (payer_mismatch, not_specialized) are CONFLICT field "warnings"
// until re-sent in `acknowledge`.
export const create = adminMutation({
  args: {
    residentId: v.id("residents"),
    form: v.optional(formRefValidator),
    effectiveFrom: v.optional(v.string()),
    ...planInputArgs,
    acknowledge: v.optional(v.array(planWarningKindValidator)),
  },
  returns: v.object({ planVersionId: v.id("servicePlans") }),
  handler: async (ctx, args) => {
    const { resident, home, today } = await currentResident(ctx, args.residentId);
    // Never materialised here: the row is an explicit act (§2.1).
    await noteFeature.requireMaterialized(ctx);
    const defaults = await defaultFormFor(ctx, resident);
    const form = args.form === undefined ? defaults.form : getForm(args.form);
    if (form === null) throw appError("VALIDATION", "Choose a note form", "form");
    const effectiveFrom = await startDate(ctx, resident._id, today, args.effectiveFrom);
    const input: PlanFieldsInput = {
      program: args.program ?? (form.header.program ? resident.serviceType : undefined),
      crspName: args.crspName,
      scCmName: args.scCmName,
      goals: args.goals,
      authorized: args.authorized,
      objectives: args.objectives,
    };
    const fields = checkPlanFields(form, input);
    const warnings: NoteWarning[] = [];
    if (defaults.agencyFormKey !== null && defaults.agencyFormKey !== form.key) warnings.push({ kind: "payer_mismatch" });
    if (form.requiresSpecializedHome && home.specializedResidential === false) warnings.push({ kind: "not_specialized" });
    const unconfirmed = warnings.filter((warning) => !(args.acknowledge ?? []).includes(warning.kind));
    if (unconfirmed.length > 0) throw warningsError(unconfirmed);
    const { planVersionId, withdrawnId } = await insertVersion(ctx, resident._id, effectiveFrom, { form, ...fields });
    await writeAudit(ctx, {
      action: "servicePlans.create",
      table: "servicePlans",
      docId: planVersionId,
      after: {
        residentId: resident._id,
        planVersionId,
        status: "active",
        formKey: form.key,
        formVersion: form.version,
        goalCount: fields.goals.length,
        objectiveCount: fields.objectives.length,
        acknowledged: warnings.map((warning) => warning.kind),
        ...(withdrawnId === null ? {} : { withdrawnId }),
      },
    });
    return { planVersionId };
  },
});

// Takes back an unused version (upcoming or not yet written against).
export const withdraw = adminMutation({
  args: { planVersionId: v.id("servicePlans") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const plan = await getOwned(ctx, "servicePlans", args.planVersionId);
    if (plan.status !== "active") throw appError("CONFLICT", "This version was already withdrawn.");
    if (plan.usedAt !== undefined) throw appError("CONFLICT", "Notes use this version, so it can't be withdrawn.");
    await ctx.db.patch("servicePlans", plan._id, { status: "withdrawn" });
    await writeAudit(ctx, {
      action: "servicePlans.withdraw",
      table: "servicePlans",
      docId: plan._id,
      before: { status: "active" },
      after: { residentId: plan.residentId, planVersionId: plan._id, status: "withdrawn" },
    });
    return null;
  },
});

// "Is the plan still current?" → Yes: stamps the version in force today.
export const confirm = adminMutation({
  args: { residentId: v.id("residents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { resident, today } = await currentResident(ctx, args.residentId);
    const plan = await versionOn(ctx, resident._id, today);
    if (plan === null) throw appError("CONFLICT", "There's no plan in force today.");
    await ctx.db.patch("servicePlans", plan._id, { confirmedAt: Date.now(), confirmedBy: ctx.member._id });
    await writeAudit(ctx, {
      action: "servicePlans.confirm",
      table: "servicePlans",
      docId: plan._id,
      after: { residentId: resident._id, planVersionId: plan._id, changed: ["confirmedAt"] },
    });
    return null;
  },
});

// "No notes from this date" (funding ended): a notesOff version, from
// tomorrow by default.
export const stopNotes = adminMutation({
  args: { residentId: v.id("residents"), from: v.optional(v.string()) },
  returns: v.object({ planVersionId: v.id("servicePlans") }),
  handler: async (ctx, args) => {
    const { resident, today } = await currentResident(ctx, args.residentId);
    const any = await ctx.db
      .query("servicePlans")
      .withIndex("by_residentId_and_status_and_effectiveFrom", (q) => q.eq("residentId", resident._id).eq("status", "active"))
      .first();
    if (any === null) throw appError("CONFLICT", "There's no plan to stop.");
    const from = await startDate(ctx, resident._id, today, args.from);
    const { planVersionId, withdrawnId } = await insertVersion(ctx, resident._id, from, { notesOff: true });
    await writeAudit(ctx, {
      action: "servicePlans.stopNotes",
      table: "servicePlans",
      docId: planVersionId,
      after: { residentId: resident._id, planVersionId, status: "active", notesOff: true, ...(withdrawnId === null ? {} : { withdrawnId }) },
    });
    return { planVersionId };
  },
});

// A new version on another form (a payer's newer revision), from tomorrow
// by default. Objectives carry over by code; the dropped codes come back so
// the Plan tab can say which.
export const upgradeForm = adminMutation({
  args: { residentId: v.id("residents"), toForm: formRefValidator, effectiveFrom: v.optional(v.string()) },
  returns: v.object({ planVersionId: v.id("servicePlans"), droppedCodes: v.array(v.string()) }),
  handler: async (ctx, args) => {
    const { resident, today } = await currentResident(ctx, args.residentId);
    const form = getForm(args.toForm);
    if (form === null) throw appError("VALIDATION", "Choose a note form", "form");
    const effectiveFrom = await startDate(ctx, resident._id, today, args.effectiveFrom);
    const base = await versionOn(ctx, resident._id, effectiveFrom);
    if (base === null || base.form === undefined) throw appError("CONFLICT", "There's no plan to upgrade.");
    if (base.form.key === form.key && base.form.version === form.version) {
      throw appError("VALIDATION", "The plan already uses this form", "form");
    }
    const { input, droppedCodes } = carryToForm(form, base);
    const fields = checkPlanFields(form, input);
    const { planVersionId, withdrawnId } = await insertVersion(ctx, resident._id, effectiveFrom, { form, ...fields });
    await writeAudit(ctx, {
      action: "servicePlans.upgradeForm",
      table: "servicePlans",
      docId: planVersionId,
      after: {
        residentId: resident._id,
        planVersionId,
        fromPlanVersionId: base._id,
        fromForm: `${base.form.key}@${base.form.version}`,
        toForm: `${form.key}@${form.version}`,
        droppedCount: droppedCodes.length,
        ...(withdrawnId === null ? {} : { withdrawnId }),
      },
    });
    return { planVersionId, droppedCodes };
  },
});
