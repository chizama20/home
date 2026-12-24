import type { FunctionReturnType } from "convex/server";

import { getErrorCode, getErrorMessage } from "@/lib/errors";
import type { api } from "../../../../convex/_generated/api";
import {
  AGENCY_PRESETS,
  agencyProblem,
  newAgencyKey,
  type Agency,
  type AgencyField,
  type AgencyOrr,
  type AgencyValues,
} from "../../../../convex/lib/agencyPresets";
import type { AgencyOverrides } from "../../../../convex/lib/agencyValidators";
import { STALE_SETTINGS } from "../../../../convex/lib/settings";
import { presetDiff, resolveLayers, type Overrides, type Preset } from "../../../../convex/lib/settingsCore";

// Settings → Organization → Funding agencies: the same merge and diff the
// server runs (lib/settings.ts), so the screen can send a matching
// confirmDiffCount and say what a reset undoes before it happens.

export type AgencySettings = FunctionReturnType<typeof api.agencySettings.get>;
export type { Agency };

// The preset the org's row is on (or, before go-live, the default).
export function presetOf(settings: AgencySettings): Preset<AgencyValues> | undefined {
  return AGENCY_PRESETS.find((p) => p.key === settings.presetKey && p.version === settings.presetVersion);
}

// The resolved values now: the preset under the row's overrides.
export function currentValues(preset: Preset<AgencyValues>, settings: AgencySettings): AgencyValues {
  return resolveLayers(preset.values, settings.overrides as Overrides<AgencyValues>);
}

// How far the org has moved from its preset: "2 changes".
export function presetChanges(preset: Preset<AgencyValues>, current: AgencyValues): string[] {
  return presetDiff(preset.values, current);
}

const AGENCY_FIELDS = ["name", "shortName", "hasOrr", "caseNumberLabel", "incidentFormKey", "noteFormKey", "verified", "hidden"] as const;
const ORR_FIELDS = ["phone", "fax", "email", "hours"] as const;

// An ORR with blanks dropped, or undefined when nothing is left.
function cleanOrr(orr: AgencyOrr | undefined): AgencyOrr | undefined {
  if (orr === undefined) return undefined;
  const out: AgencyOrr = {};
  for (const field of ORR_FIELDS) {
    const value = orr[field];
    if (value !== undefined && value !== "") out[field] = value;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

// An agency with no undefined fields (custom agencies are stored whole).
function cleanAgency(agency: Agency): Agency {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(agency)) if (value !== undefined) out[key] = value;
  const orr = cleanOrr(agency.orr);
  if (orr === undefined) delete out.orr;
  else out.orr = orr;
  return out as Agency;
}

type AgencyPatch = NonNullable<AgencyOverrides["agencies"]>[string];

// The sparse patch from a preset agency to the one wanted; null fields
// clear. null when they're the same.
function agencyPatch(base: Agency, next: Agency): AgencyPatch | null {
  const patch: Record<string, unknown> = {};
  for (const field of AGENCY_FIELDS) {
    if (next[field] !== base[field]) patch[field] = next[field] ?? null;
  }
  const nextOrr = cleanOrr(next.orr);
  if (nextOrr === undefined) {
    if (base.orr !== undefined) patch.orr = null;
  } else {
    const orr: Record<string, string | null> = {};
    for (const field of ORR_FIELDS) {
      if (nextOrr[field] !== base.orr?.[field]) orr[field] = nextOrr[field] ?? null;
    }
    if (Object.keys(orr).length > 0) patch.orr = orr;
  }
  return Object.keys(patch).length === 0 ? null : (patch as AgencyPatch);
}

// The overrides that turn the preset into `desired`: only what differs.
export function overridesFor(base: AgencyValues, desired: AgencyValues): AgencyOverrides {
  const agencies: Record<string, AgencyPatch> = {};
  for (const [key, agency] of Object.entries(base.agencies)) {
    const next = desired.agencies[key];
    if (next === undefined) continue;
    const patch = agencyPatch(agency, next);
    if (patch !== null) agencies[key] = patch;
  }
  return {
    ...(Object.keys(agencies).length === 0 ? {} : { agencies }),
    ...(desired.customAgencies.length === 0 ? {} : { customAgencies: desired.customAgencies.map(cleanAgency) }),
    ...(desired.defaultAgencyKey === base.defaultAgencyKey ? {} : { defaultAgencyKey: desired.defaultAgencyKey }),
  };
}

// What `save` needs: the new overrides and the count the server checks.
// count 0: nothing changed, so there's nothing to send.
export function planSave(
  preset: Preset<AgencyValues>,
  current: AgencyValues,
  desired: AgencyValues,
): { overrides: AgencyOverrides; confirmDiffCount: number } {
  const overrides = overridesFor(preset.values, desired);
  const next = resolveLayers(preset.values, overrides as Overrides<AgencyValues>);
  return { overrides, confirmDiffCount: presetDiff(current, next).length };
}

// The values with one agency replaced (by key), or added as the org's own.
export function withAgency(values: AgencyValues, agency: Agency): AgencyValues {
  if (Object.hasOwn(values.agencies, agency.key)) {
    return { ...values, agencies: { ...values.agencies, [agency.key]: agency } };
  }
  const index = values.customAgencies.findIndex((a) => a.key === agency.key);
  const customAgencies =
    index === -1
      ? [...values.customAgencies, agency]
      : values.customAgencies.map((a, i) => (i === index ? agency : a));
  return { ...values, customAgencies };
}

const FIELD_LABELS: Record<string, string> = {
  name: "name",
  shortName: "short name",
  hasOrr: "has a rights office",
  caseNumberLabel: "case number label",
  incidentFormKey: "incident form",
  noteFormKey: "note form",
  verified: "numbers checked",
  hidden: "hidden",
  orr: "rights office numbers",
  "orr.phone": "rights office phone",
  "orr.fax": "rights office fax",
  "orr.email": "rights office email",
  "orr.hours": "rights office hours",
};

// One changed path in words: "DWIHN: rights office phone", "Added Wayne
// Center", "Default agency". Names come from `current`, then the preset.
export function changeLabel(path: string, current: AgencyValues, preset: AgencyValues): string {
  if (path === "defaultAgencyKey") return "Default agency";
  const custom = /^customAgencies\[([^\]]+)\]/.exec(path);
  if (custom !== null) {
    const agency = current.customAgencies.find((a) => a.key === custom[1]);
    return agency === undefined ? "An agency you added" : `Added ${agency.shortName}`;
  }
  const match = /^agencies\.([^.]+)(?:\.(.+))?$/.exec(path);
  if (match !== null) {
    const [, key, field] = match;
    const short = current.agencies[key]?.shortName ?? preset.agencies[key]?.shortName ?? key;
    const label = field === undefined ? undefined : FIELD_LABELS[field];
    return label === undefined ? short : `${short}: ${label}`;
  }
  return "Another setting";
}

// The changes a reset undoes, in words, one per agency field (duplicates
// folded).
export function changeLabels(paths: readonly string[], current: AgencyValues, preset: AgencyValues): string[] {
  return [...new Set(paths.map((path) => changeLabel(path, current, preset)))];
}

export const changesText = (count: number) => (count === 1 ? "1 change" : `${count} changes`);

// The edit form, as typed.
export type AgencyForm = {
  name: string;
  shortName: string;
  caseNumberLabel: string;
  phone: string;
  fax: string;
  email: string;
  hours: string;
  hasOrr: boolean;
  verified: boolean;
};

export type AgencyFormField = "name" | "shortName" | "caseNumberLabel" | "phone" | "fax" | "email" | "hours";

export function agencyFormOf(agency: Agency | null): AgencyForm {
  return {
    name: agency?.name ?? "",
    shortName: agency?.shortName ?? "",
    caseNumberLabel: agency?.caseNumberLabel ?? "",
    phone: agency?.orr?.phone ?? "",
    fax: agency?.orr?.fax ?? "",
    email: agency?.orr?.email ?? "",
    hours: agency?.orr?.hours ?? "",
    hasOrr: agency?.hasOrr ?? true,
    verified: agency?.verified ?? false,
  };
}

const blankToUndefined = (value: string) => {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

// The agency the form describes. Editing keeps what the form doesn't show
// (forms, hidden); adding makes a new key.
export function agencyFromForm(form: AgencyForm, base: Agency | null): Agency {
  return cleanAgency({
    key: base?.key ?? newAgencyKey(),
    name: form.name.trim(),
    shortName: form.shortName.trim(),
    hasOrr: form.hasOrr,
    orr: cleanOrr({
      phone: blankToUndefined(form.phone),
      fax: blankToUndefined(form.fax),
      email: blankToUndefined(form.email),
      hours: blankToUndefined(form.hours),
    }),
    caseNumberLabel: blankToUndefined(form.caseNumberLabel),
    incidentFormKey: base?.incidentFormKey,
    noteFormKey: base?.noteFormKey,
    verified: form.verified,
    hidden: base?.hidden ?? false,
  });
}

// Server field names → this form's.
export const AGENCY_FIELD_ALIASES: Partial<Record<AgencyField, AgencyFormField>> = {
  agencyName: "name",
  shortName: "shortName",
  caseNumberLabel: "caseNumberLabel",
  orrPhone: "phone",
  orrFax: "fax",
  orrEmail: "email",
  orrHours: "hours",
};

// The form's first problem (the same check the server runs), or null.
export function agencyFormProblem(agency: Agency): { field: AgencyFormField | null; message: string } | null {
  const problem = agencyProblem(agency);
  if (problem === null) return null;
  const field = problem.field === undefined ? null : (AGENCY_FIELD_ALIASES[problem.field] ?? null);
  return { field, message: problem.message };
}

// "Phone (888) 339-5595 · Fax (313) 833-2043", or null with no numbers.
export function orrSummary(agency: Agency): string | null {
  const parts = [
    agency.orr?.phone && `Phone ${agency.orr.phone}`,
    agency.orr?.fax && `Fax ${agency.orr.fax}`,
    agency.orr?.email,
  ].filter(Boolean);
  return parts.length === 0 ? null : parts.join(" · ");
}

// Residents on an agency: those assigned to it, plus, for the default,
// those with none chosen.
export function residentsOn(settings: AgencySettings, key: string): number {
  const usage: { agencyKey: string; residents: number }[] = settings.usage;
  const assigned = usage.find((u) => u.agencyKey === key)?.residents ?? 0;
  return assigned + (key === settings.defaultAgencyKey ? settings.unsetResidents : 0);
}

// Residents assigned to an agency by name (what blocks removing it).
export function assignedTo(settings: AgencySettings, key: string): number {
  const usage: { agencyKey: string; residents: number }[] = settings.usage;
  return usage.find((u) => u.agencyKey === key)?.residents ?? 0;
}

const residentsText = (count: number) => (count === 1 ? "1 resident" : `${count} residents`);

// Why Reset can't run: a reset removes the org's own agencies, and the
// server refuses to remove one residents are on. null when it can.
export function resetBlocker(settings: AgencySettings, current: AgencyValues): string | null {
  const blocking = current.customAgencies.filter((agency) => assignedTo(settings, agency.key) > 0);
  if (blocking.length === 0) return null;
  const [first] = blocking;
  const count = assignedTo(settings, first.key);
  const more = blocking.length - 1;
  const others =
    more === 0 ? "" : more === 1 ? " Another agency you added has residents too." : ` ${more} other agencies you added have residents too.`;
  return `Move the ${residentsText(count)} on ${first.shortName} to another agency first.${others}`;
}

// What a new default does to residents with none chosen, or null when
// there are none.
export function defaultChangeText(settings: AgencySettings, nextShortName: string): string | null {
  const count = settings.unsetResidents;
  if (count === 0) return null;
  return `${residentsText(count)} with no agency chosen will use ${nextShortName}.`;
}

// The save was refused because someone else saved first.
export function isStaleSettings(err: unknown): boolean {
  return getErrorCode(err) === "CONFLICT" && getErrorMessage(err) === STALE_SETTINGS;
}
