// Funding agencies on the settings layer (sub-step F;
// docs/step-12-phase0-domain-model.md §3.1). The entry point both steps
// read through: getAgencies(ctx). Admin functions live in
// convex/agencySettings.ts.
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";
import {
  AGENCY_PRESETS,
  type Agency,
  agencyList,
  agencyProblem,
  type AgencyValues,
  CUSTOM_AGENCY_KEY,
  MAX_CUSTOM_AGENCIES,
  NO_AGENCY,
} from "./agencyPresets";
import type { AgencyOverrides } from "./agencyValidators";
import { MAX_RESIDENTS_PER_ORG } from "./residentRules";
import { defineSettingsFeature } from "./settings";

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

// Residents explicitly assigned to each agency key, and those with no key
// (funded by the org default). Entered-in-error records excluded. Bounded
// by the org's resident cap.
export async function residentsByAgency(ctx: OrgCtx): Promise<{ assigned: Map<string, number>; unset: number }> {
  const residents = await ctx.db
    .query("residents")
    .withIndex("by_orgId_and_status", (q) => q.eq("orgId", ctx.orgId))
    .take(MAX_RESIDENTS_PER_ORG);
  const assigned = new Map<string, number>();
  let unset = 0;
  for (const resident of residents) {
    if (resident.status === "entered_in_error") continue;
    if (resident.fundingAgencyKey === undefined) unset++;
    else assigned.set(resident.fundingAgencyKey, (assigned.get(resident.fundingAgencyKey) ?? 0) + 1);
  }
  return { assigned, unset };
}

export const agencyFeature = defineSettingsFeature<AgencyValues, AgencyOverrides>({
  feature: "agency",
  table: "agencySettings",
  presets: AGENCY_PRESETS,
  defaultKey: "mi_agencies",
  // How a report is filed (§2.4): an agency's form and whether it has an
  // ORR. Its numbers and hours are live (a corrected number applies now).
  effectiveDated: ["agencies.*.incidentFormKey", "agencies.*.hasOrr", "customAgencies[*].incidentFormKey", "customAgencies[*].hasOrr"],
  auditEnumPaths: ["defaultAgencyKey", "agencies.*.incidentFormKey", "agencies.*.noteFormKey", "customAgencies[*].incidentFormKey", "customAgencies[*].noteFormKey"],
  validate: async (ctx, { values, previous }) => {
    for (const [key, agency] of Object.entries(values.agencies)) {
      if (agency.key !== key) throw appError("VALIDATION", "That agency doesn't exist");
    }
    if (values.customAgencies.length > MAX_CUSTOM_AGENCIES) {
      throw appError("VALIDATION", `Add at most ${MAX_CUSTOM_AGENCIES} agencies`);
    }
    const keys = new Set(Object.keys(values.agencies));
    for (const agency of values.customAgencies) {
      if (!CUSTOM_AGENCY_KEY.test(agency.key) || keys.has(agency.key)) {
        throw appError("VALIDATION", "That agency doesn't exist");
      }
      keys.add(agency.key);
    }
    for (const agency of agencyList(values)) {
      const problem = agencyProblem(agency);
      if (problem !== null) throw appError("VALIDATION", problem.message, problem.field);
    }
    const fallback = agencyList(values).find((agency) => agency.key === values.defaultAgencyKey);
    if (values.defaultAgencyKey === NO_AGENCY || fallback === undefined || fallback.hidden) {
      throw appError("VALIDATION", "Choose a listed agency as the default", "defaultAgencyKey");
    }
    // Hide, never remove, an agency residents use.
    const removed = agencyList(previous).filter((agency) => !keys.has(agency.key));
    if (removed.length > 0) {
      const { assigned } = await residentsByAgency(ctx);
      for (const agency of removed) {
        const used = assigned.get(agency.key) ?? 0;
        if (used > 0) {
          throw appError("CONFLICT", `${used} ${used === 1 ? "resident uses" : "residents use"} this agency. Hide it instead.`);
        }
      }
    }
  },
});

// Every agency (hidden ones included, so residents already on them
// resolve), the org default, and whether the row exists. `at` resolves the
// effective-dated fields as of a record's anchor instant.
export async function getAgencies(
  ctx: QueryCtx,
  orgId: Id<"orgs">,
  options: { at?: number } = {},
): Promise<{ agencies: Agency[]; defaultAgencyKey: string; materialized: boolean; rev: number }> {
  const resolved = await agencyFeature.resolve(ctx, orgId, options);
  return {
    agencies: agencyList(resolved.values),
    defaultAgencyKey: resolved.values.defaultAgencyKey,
    materialized: resolved.materialized,
    rev: resolved.rev,
  };
}

// A resident's fundingAgencyKey as given to create / updateDetails: "none",
// or a listed agency that isn't hidden (a hidden one only if it's already
// theirs).
export async function checkFundingAgencyKey(
  ctx: OrgCtx,
  key: string,
  resident: Pick<Doc<"residents">, "fundingAgencyKey"> | null,
): Promise<string> {
  if (key === NO_AGENCY) return key;
  const { agencies } = await getAgencies(ctx, ctx.orgId);
  const agency = agencies.find((a) => a.key === key);
  if (agency === undefined || (agency.hidden && resident?.fundingAgencyKey !== key)) {
    throw appError("VALIDATION", "Choose a listed agency", "fundingAgencyKey");
  }
  return key;
}
