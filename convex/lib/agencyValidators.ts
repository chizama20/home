// Convex validators for funding agencies (sub-step F). The overrides are
// sparse and strict: every field optional, no v.any(); null clears an
// optional preset field. The type check at the bottom fails the build if
// the validators drift from lib/agencyPresets.ts.
import { v, type Infer } from "convex/values";
import type { Agency } from "./agencyPresets";

const orrValidator = v.object({
  phone: v.optional(v.string()),
  fax: v.optional(v.string()),
  email: v.optional(v.string()),
  hours: v.optional(v.string()),
});

export const agencyValidator = v.object({
  key: v.string(),
  name: v.string(),
  shortName: v.string(),
  hasOrr: v.boolean(),
  orr: v.optional(orrValidator),
  caseNumberLabel: v.optional(v.string()),
  incidentFormKey: v.optional(v.string()),
  noteFormKey: v.optional(v.string()),
  verified: v.boolean(),
  hidden: v.boolean(),
});

const nullableString = v.optional(v.union(v.string(), v.null()));

// A preset agency's patch: anything but its key.
const agencyPatchValidator = v.object({
  name: v.optional(v.string()),
  shortName: v.optional(v.string()),
  hasOrr: v.optional(v.boolean()),
  orr: v.optional(
    v.union(
      v.object({ phone: nullableString, fax: nullableString, email: nullableString, hours: nullableString }),
      v.null(),
    ),
  ),
  caseNumberLabel: nullableString,
  incidentFormKey: nullableString,
  noteFormKey: nullableString,
  verified: v.optional(v.boolean()),
  hidden: v.optional(v.boolean()),
});

export const agencyOverridesValidator = v.object({
  // Patches to the preset's agencies, by key.
  agencies: v.optional(v.record(v.string(), agencyPatchValidator)),
  // The org's own agencies (≤ 20), keys "a_" + 8 base32 characters.
  customAgencies: v.optional(v.array(agencyValidator)),
  defaultAgencyKey: v.optional(v.string()),
});

export type AgencyOverrides = Infer<typeof agencyOverridesValidator>;

// Compile-time: the agency validator fits the pure type.
type Fits<A, B> = [A] extends [B] ? true : false;
const drift: Fits<Infer<typeof agencyValidator>, Agency> = true;
void drift;
