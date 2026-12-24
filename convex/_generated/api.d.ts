/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agencySettings from "../agencySettings.js";
import type * as auth from "../auth.js";
import type * as authCodes from "../authCodes.js";
import type * as availability from "../availability.js";
import type * as crons from "../crons.js";
import type * as homes from "../homes.js";
import type * as http from "../http.js";
import type * as inviteLinks from "../inviteLinks.js";
import type * as invites from "../invites.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_agencies from "../lib/agencies.js";
import type * as lib_agencyPresets from "../lib/agencyPresets.js";
import type * as lib_agencyValidators from "../lib/agencyValidators.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_availabilityRules from "../lib/availabilityRules.js";
import type * as lib_coverage from "../lib/coverage.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_emailAddress from "../lib/emailAddress.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_homeRules from "../lib/homeRules.js";
import type * as lib_incidentForms from "../lib/incidentForms.js";
import type * as lib_incidentRules from "../lib/incidentRules.js";
import type * as lib_inviteRules from "../lib/inviteRules.js";
import type * as lib_inviteToken from "../lib/inviteToken.js";
import type * as lib_invites from "../lib/invites.js";
import type * as lib_localTime from "../lib/localTime.js";
import type * as lib_memberZone from "../lib/memberZone.js";
import type * as lib_members from "../lib/members.js";
import type * as lib_noteDay from "../lib/noteDay.js";
import type * as lib_noteForms from "../lib/noteForms.js";
import type * as lib_noteSettings from "../lib/noteSettings.js";
import type * as lib_noteValidators from "../lib/noteValidators.js";
import type * as lib_notesHome from "../lib/notesHome.js";
import type * as lib_notificationRules from "../lib/notificationRules.js";
import type * as lib_notificationText from "../lib/notificationText.js";
import type * as lib_notifications from "../lib/notifications.js";
import type * as lib_passwordChecks from "../lib/passwordChecks.js";
import type * as lib_payPeriods from "../lib/payPeriods.js";
import type * as lib_payrollExport from "../lib/payrollExport.js";
import type * as lib_planRules from "../lib/planRules.js";
import type * as lib_platformAudit from "../lib/platformAudit.js";
import type * as lib_platformRules from "../lib/platformRules.js";
import type * as lib_punchEdits from "../lib/punchEdits.js";
import type * as lib_punchRules from "../lib/punchRules.js";
import type * as lib_punches from "../lib/punches.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_requestRules from "../lib/requestRules.js";
import type * as lib_residentAccess from "../lib/residentAccess.js";
import type * as lib_residentCompliance from "../lib/residentCompliance.js";
import type * as lib_residentDocumentRules from "../lib/residentDocumentRules.js";
import type * as lib_residentRules from "../lib/residentRules.js";
import type * as lib_residentValidators from "../lib/residentValidators.js";
import type * as lib_scheduleWarnings from "../lib/scheduleWarnings.js";
import type * as lib_settings from "../lib/settings.js";
import type * as lib_settingsCore from "../lib/settingsCore.js";
import type * as lib_shiftFormat from "../lib/shiftFormat.js";
import type * as lib_shiftRequests from "../lib/shiftRequests.js";
import type * as lib_shiftRules from "../lib/shiftRules.js";
import type * as lib_shifts from "../lib/shifts.js";
import type * as lib_signatures from "../lib/signatures.js";
import type * as lib_slug from "../lib/slug.js";
import type * as lib_timeOff from "../lib/timeOff.js";
import type * as lib_timeOffRules from "../lib/timeOffRules.js";
import type * as lib_timesheetLock from "../lib/timesheetLock.js";
import type * as lib_timesheetMath from "../lib/timesheetMath.js";
import type * as lib_timesheetValidators from "../lib/timesheetValidators.js";
import type * as lib_timesheets from "../lib/timesheets.js";
import type * as lib_timezones from "../lib/timezones.js";
import type * as lib_validators from "../lib/validators.js";
import type * as members from "../members.js";
import type * as noteSettings from "../noteSettings.js";
import type * as notifications from "../notifications.js";
import type * as orgs from "../orgs.js";
import type * as passwordRequirements from "../passwordRequirements.js";
import type * as payroll from "../payroll.js";
import type * as platform from "../platform.js";
import type * as punchCorrections from "../punchCorrections.js";
import type * as punches from "../punches.js";
import type * as requests from "../requests.js";
import type * as residentAccess from "../residentAccess.js";
import type * as residentContacts from "../residentContacts.js";
import type * as residentDocuments from "../residentDocuments.js";
import type * as residentFiles from "../residentFiles.js";
import type * as residentWeights from "../residentWeights.js";
import type * as residents from "../residents.js";
import type * as scheduleWarnings from "../scheduleWarnings.js";
import type * as servicePlans from "../servicePlans.js";
import type * as shiftRequests from "../shiftRequests.js";
import type * as shifts from "../shifts.js";
import type * as timeOff from "../timeOff.js";
import type * as timesheets from "../timesheets.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agencySettings: typeof agencySettings;
  auth: typeof auth;
  authCodes: typeof authCodes;
  availability: typeof availability;
  crons: typeof crons;
  homes: typeof homes;
  http: typeof http;
  inviteLinks: typeof inviteLinks;
  invites: typeof invites;
  "lib/access": typeof lib_access;
  "lib/agencies": typeof lib_agencies;
  "lib/agencyPresets": typeof lib_agencyPresets;
  "lib/agencyValidators": typeof lib_agencyValidators;
  "lib/audit": typeof lib_audit;
  "lib/availabilityRules": typeof lib_availabilityRules;
  "lib/coverage": typeof lib_coverage;
  "lib/email": typeof lib_email;
  "lib/emailAddress": typeof lib_emailAddress;
  "lib/errors": typeof lib_errors;
  "lib/homeRules": typeof lib_homeRules;
  "lib/incidentForms": typeof lib_incidentForms;
  "lib/incidentRules": typeof lib_incidentRules;
  "lib/inviteRules": typeof lib_inviteRules;
  "lib/inviteToken": typeof lib_inviteToken;
  "lib/invites": typeof lib_invites;
  "lib/localTime": typeof lib_localTime;
  "lib/memberZone": typeof lib_memberZone;
  "lib/members": typeof lib_members;
  "lib/noteDay": typeof lib_noteDay;
  "lib/noteForms": typeof lib_noteForms;
  "lib/noteSettings": typeof lib_noteSettings;
  "lib/noteValidators": typeof lib_noteValidators;
  "lib/notesHome": typeof lib_notesHome;
  "lib/notificationRules": typeof lib_notificationRules;
  "lib/notificationText": typeof lib_notificationText;
  "lib/notifications": typeof lib_notifications;
  "lib/passwordChecks": typeof lib_passwordChecks;
  "lib/payPeriods": typeof lib_payPeriods;
  "lib/payrollExport": typeof lib_payrollExport;
  "lib/planRules": typeof lib_planRules;
  "lib/platformAudit": typeof lib_platformAudit;
  "lib/platformRules": typeof lib_platformRules;
  "lib/punchEdits": typeof lib_punchEdits;
  "lib/punchRules": typeof lib_punchRules;
  "lib/punches": typeof lib_punches;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/requestRules": typeof lib_requestRules;
  "lib/residentAccess": typeof lib_residentAccess;
  "lib/residentCompliance": typeof lib_residentCompliance;
  "lib/residentDocumentRules": typeof lib_residentDocumentRules;
  "lib/residentRules": typeof lib_residentRules;
  "lib/residentValidators": typeof lib_residentValidators;
  "lib/scheduleWarnings": typeof lib_scheduleWarnings;
  "lib/settings": typeof lib_settings;
  "lib/settingsCore": typeof lib_settingsCore;
  "lib/shiftFormat": typeof lib_shiftFormat;
  "lib/shiftRequests": typeof lib_shiftRequests;
  "lib/shiftRules": typeof lib_shiftRules;
  "lib/shifts": typeof lib_shifts;
  "lib/signatures": typeof lib_signatures;
  "lib/slug": typeof lib_slug;
  "lib/timeOff": typeof lib_timeOff;
  "lib/timeOffRules": typeof lib_timeOffRules;
  "lib/timesheetLock": typeof lib_timesheetLock;
  "lib/timesheetMath": typeof lib_timesheetMath;
  "lib/timesheetValidators": typeof lib_timesheetValidators;
  "lib/timesheets": typeof lib_timesheets;
  "lib/timezones": typeof lib_timezones;
  "lib/validators": typeof lib_validators;
  members: typeof members;
  noteSettings: typeof noteSettings;
  notifications: typeof notifications;
  orgs: typeof orgs;
  passwordRequirements: typeof passwordRequirements;
  payroll: typeof payroll;
  platform: typeof platform;
  punchCorrections: typeof punchCorrections;
  punches: typeof punches;
  requests: typeof requests;
  residentAccess: typeof residentAccess;
  residentContacts: typeof residentContacts;
  residentDocuments: typeof residentDocuments;
  residentFiles: typeof residentFiles;
  residentWeights: typeof residentWeights;
  residents: typeof residents;
  scheduleWarnings: typeof scheduleWarnings;
  servicePlans: typeof servicePlans;
  shiftRequests: typeof shiftRequests;
  shifts: typeof shifts;
  timeOff: typeof timeOff;
  timesheets: typeof timesheets;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
