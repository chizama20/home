// Funding agencies (Steps 11 and 12, sub-step F;
// docs/step-12-phase0-domain-model.md §3.1), shared by the server and the
// UI. Pure: no server imports.
//
// A resident's funding agency is a record field (residents.fundingAgencyKey);
// the agency list is a setting (agencySettings) on the shared settings
// layer. Settings hold no PHI: names, office numbers and booleans only.
import { isValidEmail } from "./emailAddress";
import { PHONE_PATTERN } from "./residentRules";
import { isIncidentFormKey } from "./incidentForms";
import { NOTE_FORMS } from "./noteForms";
import type { Preset } from "./settingsCore";

export type AgencyOrr = { phone?: string; fax?: string; email?: string; hours?: string };

export type Agency = {
  key: string;
  name: string;
  shortName: string;
  // Has an Office of Recipient Rights to notify.
  hasOrr: boolean;
  orr?: AgencyOrr;
  caseNumberLabel?: string;
  // Printed forms, `key@version` (Step 12's INCIDENT_FORMS, Step 11's note
  // forms). Step 11's plan wizard defaults a resident's note form from it.
  incidentFormKey?: string;
  noteFormKey?: string;
  // We checked the numbers; false shows "Not verified".
  verified: boolean;
  // No new assignments; residents already on it keep it.
  hidden: boolean;
};

// The resolved setting: the preset's agencies by key (patched by key in the
// overrides), the org's own agencies appended, and the default.
export type AgencyValues = {
  agencies: Record<string, Agency>;
  customAgencies: Agency[];
  defaultAgencyKey: string;
};

// residents.fundingAgencyKey "none": no community mental health funding.
export const NO_AGENCY = "none";
export const MAX_CUSTOM_AGENCIES = 20;
export const AGENCY_NAME_MAX = 80;
export const AGENCY_SHORT_NAME_MAX = 20;
export const CASE_NUMBER_LABEL_MAX = 30;
export const AGENCY_PHONE_MAX = 30;
export const AGENCY_EMAIL_MAX = 254;
export const AGENCY_HOURS_MAX = 60;

// An org's own agency: "a_" plus 8 base32 characters.
export const CUSTOM_AGENCY_KEY = /^a_[a-z2-7]{8}$/;

// A new custom agency key (the UI calls it when adding one).
export function newAgencyKey(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `a_${[...bytes].map((byte) => alphabet[byte % 32]).join("")}`;
}

// Published presets never change: a fix ships as a new version (hash test).
export const MI_AGENCIES_V1: Preset<AgencyValues> = {
  key: "mi_agencies",
  version: 1,
  label: "Michigan community mental health",
  values: {
    agencies: {
      dwihn: {
        key: "dwihn",
        name: "Detroit Wayne Integrated Health Network",
        shortName: "DWIHN",
        hasOrr: true,
        orr: { phone: "(888) 339-5595", fax: "(313) 833-2043", hours: "Mon–Fri 8:00–4:30" },
        caseNumberLabel: "MH-WIN member #",
        incidentFormKey: "lara_dwihn@1",
        noteFormKey: "dwihn_licensed@1",
        verified: true,
        hidden: false,
      },
      // We don't invent numbers: blank until an admin enters them.
      ochn: {
        key: "ochn",
        name: "Oakland Community Health Network",
        shortName: "OCHN",
        hasOrr: true,
        verified: false,
        hidden: false,
      },
    },
    customAgencies: [],
    defaultAgencyKey: "dwihn",
  },
};

export const AGENCY_PRESETS: readonly Preset<AgencyValues>[] = [MI_AGENCIES_V1];

// Every agency in display order: the preset's, then the org's own.
export function agencyList(values: AgencyValues): Agency[] {
  return [...Object.values(values.agencies), ...values.customAgencies];
}

// The agency funding a resident: their own key, else the org default;
// "none" (or a key no longer listed) is no agency. Hidden agencies still
// count for residents already on them.
export function effectiveAgency(
  resident: { fundingAgencyKey?: string },
  agencies: { agencies: readonly Agency[]; defaultAgencyKey: string },
): Agency | null {
  const key = resident.fundingAgencyKey ?? agencies.defaultAgencyKey;
  if (key === NO_AGENCY) return null;
  return agencies.agencies.find((agency) => agency.key === key) ?? null;
}

export type AgencyField =
  | "agencyName"
  | "shortName"
  | "caseNumberLabel"
  | "orrPhone"
  | "orrFax"
  | "orrEmail"
  | "orrHours"
  | "defaultAgencyKey";

// One resolved agency's problem, or null. Fixed-text messages.
export function agencyProblem(agency: Agency): { field?: AgencyField; message: string } | null {
  // Raw lengths: what is stored is what was checked.
  const text = (value: string | undefined, max: number) => value === undefined || value.length <= max;
  if (agency.name.trim() === "" || !text(agency.name, AGENCY_NAME_MAX)) {
    return { field: "agencyName", message: `Enter a name of ${AGENCY_NAME_MAX} characters or fewer` };
  }
  if (agency.shortName.trim() === "" || !text(agency.shortName, AGENCY_SHORT_NAME_MAX)) {
    return { field: "shortName", message: `Enter a short name of ${AGENCY_SHORT_NAME_MAX} characters or fewer` };
  }
  if (!text(agency.caseNumberLabel, CASE_NUMBER_LABEL_MAX)) {
    return { field: "caseNumberLabel", message: `Keep it to ${CASE_NUMBER_LABEL_MAX} characters or fewer` };
  }
  const phone = (value: string | undefined) =>
    value === undefined || (value.length <= AGENCY_PHONE_MAX && PHONE_PATTERN.test(value));
  if (!phone(agency.orr?.phone)) return { field: "orrPhone", message: "Enter a phone number" };
  if (!phone(agency.orr?.fax)) return { field: "orrFax", message: "Enter a fax number" };
  const email = agency.orr?.email;
  if (email !== undefined && (email.length > AGENCY_EMAIL_MAX || !isValidEmail(email))) {
    return { field: "orrEmail", message: "Enter an email address" };
  }
  if (!text(agency.orr?.hours, AGENCY_HOURS_MAX)) {
    return { field: "orrHours", message: `Keep it to ${AGENCY_HOURS_MAX} characters or fewer` };
  }
  // Forms are code constants: only a published key@version is accepted.
  if (agency.incidentFormKey !== undefined && !isIncidentFormKey(agency.incidentFormKey)) {
    return { message: "That form doesn't exist" };
  }
  if (agency.noteFormKey !== undefined && !Object.hasOwn(NOTE_FORMS, agency.noteFormKey)) {
    return { message: "That form doesn't exist" };
  }
  return null;
}
