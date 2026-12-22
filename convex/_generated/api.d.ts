/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as authCodes from "../authCodes.js";
import type * as crons from "../crons.js";
import type * as homes from "../homes.js";
import type * as http from "../http.js";
import type * as inviteLinks from "../inviteLinks.js";
import type * as invites from "../invites.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_emailAddress from "../lib/emailAddress.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_homeRules from "../lib/homeRules.js";
import type * as lib_inviteRules from "../lib/inviteRules.js";
import type * as lib_inviteToken from "../lib/inviteToken.js";
import type * as lib_invites from "../lib/invites.js";
import type * as lib_localTime from "../lib/localTime.js";
import type * as lib_notificationRules from "../lib/notificationRules.js";
import type * as lib_notificationText from "../lib/notificationText.js";
import type * as lib_notifications from "../lib/notifications.js";
import type * as lib_platformAudit from "../lib/platformAudit.js";
import type * as lib_platformRules from "../lib/platformRules.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_shiftFormat from "../lib/shiftFormat.js";
import type * as lib_shiftRequests from "../lib/shiftRequests.js";
import type * as lib_shiftRules from "../lib/shiftRules.js";
import type * as lib_shifts from "../lib/shifts.js";
import type * as lib_slug from "../lib/slug.js";
import type * as lib_timezones from "../lib/timezones.js";
import type * as lib_validators from "../lib/validators.js";
import type * as members from "../members.js";
import type * as notifications from "../notifications.js";
import type * as orgs from "../orgs.js";
import type * as passwordRequirements from "../passwordRequirements.js";
import type * as platform from "../platform.js";
import type * as shiftRequests from "../shiftRequests.js";
import type * as shifts from "../shifts.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  authCodes: typeof authCodes;
  crons: typeof crons;
  homes: typeof homes;
  http: typeof http;
  inviteLinks: typeof inviteLinks;
  invites: typeof invites;
  "lib/access": typeof lib_access;
  "lib/audit": typeof lib_audit;
  "lib/email": typeof lib_email;
  "lib/emailAddress": typeof lib_emailAddress;
  "lib/errors": typeof lib_errors;
  "lib/homeRules": typeof lib_homeRules;
  "lib/inviteRules": typeof lib_inviteRules;
  "lib/inviteToken": typeof lib_inviteToken;
  "lib/invites": typeof lib_invites;
  "lib/localTime": typeof lib_localTime;
  "lib/notificationRules": typeof lib_notificationRules;
  "lib/notificationText": typeof lib_notificationText;
  "lib/notifications": typeof lib_notifications;
  "lib/platformAudit": typeof lib_platformAudit;
  "lib/platformRules": typeof lib_platformRules;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/shiftFormat": typeof lib_shiftFormat;
  "lib/shiftRequests": typeof lib_shiftRequests;
  "lib/shiftRules": typeof lib_shiftRules;
  "lib/shifts": typeof lib_shifts;
  "lib/slug": typeof lib_slug;
  "lib/timezones": typeof lib_timezones;
  "lib/validators": typeof lib_validators;
  members: typeof members;
  notifications: typeof notifications;
  orgs: typeof orgs;
  passwordRequirements: typeof passwordRequirements;
  platform: typeof platform;
  shiftRequests: typeof shiftRequests;
  shifts: typeof shifts;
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
