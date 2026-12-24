// All outgoing email: the Resend client, the templates, and the dev-only
// code logging. Rule (PLAN.md §11, Dec 20): no resident data / PHI in any
// email, ever. Resend won't sign a BAA. Templates take only what they print.
import { Resend } from "@convex-dev/resend";
import { AUTH_CODE_LENGTH, AUTH_CODE_TTL_MINUTES } from "../authCodes";
import { components } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { env, type ActionCtx, type MutationCtx } from "../_generated/server";
import { normalizeEmail } from "./emailAddress";
import { INVITE_TTL_DAYS } from "./inviteRules";
import { rateLimitedError } from "./errors";
import {
  noticeLink,
  noticeText,
  punchNoticeText,
  schedulePostedSentence,
  timeOffNoticeText,
  type NoticeHome,
  type ShiftNotice,
  type TimeOffNoticeFields,
} from "./notificationText";
import { rateLimiter } from "./rateLimits";
import { formatShiftWhen } from "./shiftFormat";

// Resend's shared sender; only accepted in test mode. Set EMAIL_FROM once a
// sending domain is verified.
const DEFAULT_FROM = "Home <onboarding@resend.dev>";

// Re-exported for convex/auth.ts and the tests.
export { AUTH_CODE_LENGTH, AUTH_CODE_TTL_MINUTES };

export type AuthCodePurpose = "verify" | "reset";

const PER_EMAIL_LIMIT_MESSAGE =
  "Too many codes were sent to this email. Try again later.";
const GLOBAL_LIMIT_MESSAGE = "We can't send codes right now. Try again later.";

// An 8-digit code from crypto.getRandomValues (a per-execution ChaCha12
// CSPRNG in the Convex runtime, research §3.1). Rejection sampling keeps
// every code equally likely: values at or above the largest multiple of
// 10^8 below 2^32 are redrawn instead of being folded in by `%`.
export function generateAuthCode(): string {
  const range = 10 ** AUTH_CODE_LENGTH;
  const limit = Math.floor(2 ** 32 / range) * range;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) {
      return (buffer[0] % range).toString().padStart(AUTH_CODE_LENGTH, "0");
    }
  }
}

function authCodeEmail(
  purpose: AuthCodePurpose,
  code: string,
): { subject: string; text: string } {
  if (purpose === "verify") {
    return {
      subject: "Verify your email for Home",
      text: [
        "Your Home verification code is:",
        "",
        code,
        "",
        `Enter it in Home to verify your email. It expires in ${AUTH_CODE_TTL_MINUTES} minutes.`,
        "",
        "If you didn't try to sign in to Home, you can ignore this email.",
        "",
        "Home",
      ].join("\n"),
    };
  }
  return {
    subject: "Reset your Home password",
    text: [
      "Your Home password reset code is:",
      "",
      code,
      "",
      `Enter it in Home with your new password. It expires in ${AUTH_CODE_TTL_MINUTES} minutes.`,
      "",
      "If you didn't ask to reset your password, you can ignore this email. Your password hasn't changed.",
      "",
      "Home",
    ].join("\n"),
  };
}

// RESEND_TEST_MODE: unset or "true" -> test mode on, "false" -> off.
// Anything else (e.g. "False") throws instead of silently staying in test
// mode. convex.config.ts declares the same two literals; this re-check is
// here because `env` is process.env at runtime.
function resendTestMode(): boolean {
  const value: string | undefined = env.RESEND_TEST_MODE;
  if (value === undefined || value === "true") return true;
  if (value === "false") return false;
  throw new Error('RESEND_TEST_MODE must be "true" or "false"');
}

// Mirrors @convex-dev/resend 0.2.10's isTestEmail (src/component/lib.ts:44):
// the only recipients the component accepts in test mode.
function isResendTestAddress(email: string): boolean {
  const [local, domain] = email.split("@");
  if (domain !== "resend.dev") return false;
  return ["delivered", "bounced", "complained"].some(
    (name) => local === name || local.startsWith(`${name}+`),
  );
}

// "unique-bandicoot-232" from "https://unique-bandicoot-232.convex.cloud"
// (optionally with a region segment). null for anything else, including
// local backends and custom domains, so the dev logging gate fails closed.
export function deploymentNameFromCloudUrl(
  cloudUrl: string | undefined,
): string | null {
  const match = /^https:\/\/([a-z0-9-]+)(?:\.[a-z0-9-]+)?\.convex\.cloud\/?$/.exec(
    cloudUrl ?? "",
  );
  return match === null ? null : match[1];
}

// Dev-only logging of auth codes and invite links to the
// Convex logs, so a second account can be tested before a sending domain
// exists. On only when all three hold:
// 1. DEV_LOG_AUTH_LINKS is set to this deployment's own name. Env vars are
//    per deployment and the name comes from CONVEX_CLOUD_URL, which Convex
//    sets, so a value copied to another deployment (e.g. production) names
//    the wrong deployment and is refused.
// 2. That name parses from CONVEX_CLOUD_URL (fails closed otherwise).
// 3. Resend test mode is on. Production must turn test mode off to email
//    real people, so a production-like deployment never logs codes.
export function devEmailLoggingEnabled(vars: {
  flag: string | undefined;
  cloudUrl: string | undefined;
  testMode: boolean;
}): boolean {
  if (vars.flag === undefined || vars.flag === "" || !vars.testMode) {
    return false;
  }
  const name = deploymentNameFromCloudUrl(vars.cloudUrl);
  return name !== null && vars.flag === name;
}

// Spends one token of `limit`. True when the send may go ahead. When limited:
// a reset returns false (no email, but the same response as a sent code, so
// the reset request stays consistent; OWASP Forgot Password. Sign-up,
// email-verification and timing still reveal whether an account exists; see
// convex/auth.ts), and a verification code throws RATE_LIMITED. The warning
// names only the limit, never the address.
async function allowSend(
  ctx: ActionCtx,
  purpose: AuthCodePurpose,
  limit: "authEmail" | "authEmailGlobal",
  key: string | undefined,
  message: string,
): Promise<boolean> {
  const { ok, retryAfter } = await rateLimiter.limit(ctx, limit, { key });
  if (ok) return true;
  const what = purpose === "reset" ? "Password reset" : "Verification";
  console.warn(`${what} code not sent: ${limit} rate limit`);
  if (purpose === "reset") return false;
  throw rateLimitedError(message, retryAfter);
}

// The sign-in action contexts of reset and resend code requests, marked by
// convex/auth.ts after it spends authResetGlobal for them. Convex Auth hands
// the same ctx object from the provider's authorize down to
// sendVerificationRequest (handleCredentials -> Password.authorize ->
// signInViaProvider -> signInImpl -> handleEmailAndPhoneProvider in
// @convex-dev/auth 0.0.100), so the send can tell them apart from sign-up
// and unverified sign-in sends. If a library change breaks that, an
// unmarked send spends authEmailGlobal too: limited twice, never unlimited.
// A WeakSet, so a finished action's ctx is never kept alive.
const codeRequestContexts = new WeakSet<ActionCtx>();

export function markCodeRequest(ctx: ActionCtx): void {
  codeRequestContexts.add(ctx);
}

// Sends a verification or reset code. Called from the Convex Auth email
// providers' sendVerificationRequest, which receives the action ctx as an
// undocumented second argument in v1 (research §4.4; signIn.ts:154-172 in
// @convex-dev/auth 0.0.100). Without ctx we refuse rather than skip the
// rate limit.
export async function sendAuthCodeEmail(
  ctx: ActionCtx | undefined,
  purpose: AuthCodePurpose,
  rawTo: string,
  code: string,
): Promise<void> {
  if (ctx === undefined) {
    throw new Error("Convex Auth did not pass ctx to sendVerificationRequest");
  }
  const to = normalizeEmail(rawTo);
  // Read before the limiter so a bad setting doesn't spend the user's quota.
  const testMode = resendTestMode();

  // Per email first, then the global cap (lib/rateLimits.ts). Reset and
  // resend requests already spent authResetGlobal instead.
  const allowed =
    (await allowSend(ctx, purpose, "authEmail", to, PER_EMAIL_LIMIT_MESSAGE)) &&
    (codeRequestContexts.has(ctx) ||
      (await allowSend(ctx, purpose, "authEmailGlobal", undefined, GLOBAL_LIMIT_MESSAGE)));
  if (!allowed) return;

  const delivery = deliveryFor(to, testMode);
  if (delivery.devLogging) {
    console.log(`[DEV_LOG_AUTH_LINKS] ${purpose} code for ${to}: ${code}`);
  }
  if (delivery.devLogging && !delivery.deliverable) {
    // The logged code is the only copy; Resend would refuse this send.
    return;
  }
  await enqueue(ctx, delivery, { to, ...authCodeEmail(purpose, code) });
}

type Delivery = {
  apiKey: string;
  testMode: boolean;
  // The dev-only logging gate passed (devEmailLoggingEnabled).
  devLogging: boolean;
  // Resend would accept this send: a key is set, and test mode is off or
  // the recipient is a Resend test address.
  deliverable: boolean;
};

function deliveryFor(to: string, testMode: boolean): Delivery {
  const apiKey = env.RESEND_API_KEY ?? "";
  return {
    apiKey,
    testMode,
    devLogging: devEmailLoggingEnabled({
      flag: env.DEV_LOG_AUTH_LINKS,
      cloudUrl: env.CONVEX_CLOUD_URL,
      testMode,
    }),
    deliverable: apiKey !== "" && (!testMode || isResendTestAddress(to)),
  };
}

// Enqueues through the Resend component. From a mutation, the enqueue
// commits or rolls back with the mutation's own writes.
async function enqueue(
  ctx: MutationCtx | ActionCtx,
  delivery: Delivery,
  email: { to: string; subject: string; text: string; idempotencyKey?: string },
): Promise<void> {
  const { apiKey, testMode } = delivery;
  await new Resend(components.resend, { apiKey, testMode }).sendEmail(ctx, {
    from: env.EMAIL_FROM ?? DEFAULT_FROM,
    ...email,
  });
}

export type InviteEmail = {
  inviteId: Id<"invites">;
  // The invite's sendCount after this send; with inviteId it forms the
  // idempotency key, so each send (create, every resend) is one email.
  sendCount: number;
  // Normalized.
  to: string;
  firstName: string | undefined;
  orgName: string;
  inviterFirstName: string | null;
  role: "admin" | "staff";
  // The raw token. It goes into the link and nowhere else.
  token: string;
};

// The invite link. Built from SITE_URL, never from a request Host header
// (research §3.2, OWASP).
function inviteLink(token: string): string {
  const base = siteUrl();
  if (base === null) {
    throw new Error("SITE_URL is not set; invite links can't be built");
  }
  return `${base}/invite/${token}`;
}

function inviteEmailContent(
  invite: InviteEmail,
  link: string,
): { subject: string; text: string } {
  const inviter = invite.inviterFirstName ?? "An admin";
  const role = invite.role === "admin" ? "an admin" : "a staff member";
  return {
    subject: `${inviter} invited you to ${invite.orgName} on Home`,
    text: [
      invite.firstName === undefined ? "Hi," : `Hi ${invite.firstName},`,
      "",
      `${inviter} invited you to join ${invite.orgName} on Home as ${role}.`,
      "",
      "Accept the invite:",
      link,
      "",
      `This invite expires in ${INVITE_TTL_DAYS} days. Sign in or create an account with this email address (${invite.to}) to accept it.`,
      "",
      "If you weren't expecting this, you can ignore this email.",
      "",
      "Home",
    ].join("\n"),
  };
}

// Enqueues an invite email in the calling mutation's transaction. Carries
// only the org name, the inviter's first name, the role and the link: never
// resident data (PLAN.md §11, Dec 20). Logs the link only when the dev gate
// passes, and then skips a send Resend would refuse (same rule as codes).
export async function sendInviteEmail(
  ctx: MutationCtx,
  invite: InviteEmail,
): Promise<void> {
  const link = inviteLink(invite.token);
  const delivery = deliveryFor(invite.to, resendTestMode());
  if (delivery.devLogging) {
    console.log(`[DEV_LOG_AUTH_LINKS] invite link for ${invite.to}: ${link}`);
  }
  if (delivery.devLogging && !delivery.deliverable) {
    return;
  }
  await enqueue(ctx, delivery, {
    to: invite.to,
    ...inviteEmailContent(invite, link),
    idempotencyKey: `invite:${invite.inviteId}:${invite.sendCount}`,
  });
}

// SITE_URL without trailing slashes, or null when unset.
function siteUrl(): string | null {
  const value = env.SITE_URL;
  return value === undefined || value === "" ? null : value.replace(/\/+$/, "");
}

// The My shifts link in schedule emails (the same page in-app notices
// open, lib/notificationText.ts noticeLink). `weekDate` is any local day of
// the week to open.
function myShiftsLink(orgSlug: string, weekDate: string, base: string): string {
  return `${base}${noticeLink({ kind: "shiftChanged", weekDate }, orgSlug)}`;
}

// Publish digest: the member's published shifts at one home that week.
// Prints only the home name, dates and times (never a note, never resident
// data).
function scheduleDigestContent(
  home: NoticeHome,
  weekStartDate: string,
  shifts: { startsAt: number; endsAt: number }[],
  link: string,
): { subject: string; text: string } {
  const sentence = schedulePostedSentence(weekStartDate, home.name);
  return {
    subject: sentence,
    text: [
      `${sentence}:`,
      "",
      ...shifts.map((s) => formatShiftWhen(s.startsAt, s.endsAt, home.timezone)),
      "",
      "See your shifts:",
      link,
      "",
      "Home",
    ].join("\n"),
  };
}

function shiftNoticeSubject(notice: ShiftNotice, homeName: string): string {
  if (notice.kind === "requestDecided") {
    return notice.outcome === "approved"
      ? `Shift request approved at ${homeName}`
      : `Shift request not approved at ${homeName}`;
  }
  return notice.kind === "shiftAssigned"
    ? `New shift at ${homeName}`
    : `Schedule change at ${homeName}`;
}

// Assignment/edit/removal notice or a request's answer: the same one line
// the app shows (never a note or a request's reason).
function shiftChangeContent(
  notice: ShiftNotice,
  home: NoticeHome,
  link: string,
): { subject: string; text: string } {
  return {
    subject: shiftNoticeSubject(notice, home.name),
    text: [noticeText(notice, home).body, "", "See your shifts:", link, "", "Home"].join("\n"),
  };
}

export type ScheduleEmail = {
  orgId: Id<"orgs">;
  orgSlug: string;
  memberId: Id<"members">;
  // Normalized, verified.
  to: string;
  home: NoticeHome;
  // One email per notification row: the key is "notification:<id>".
  notificationId: Id<"notifications">;
} & (
  | {
      kind: "shiftsPublished";
      weekStartDate: string;
      shifts: { startsAt: number; endsAt: number }[];
    }
  | (ShiftNotice & { weekDate: string })
);

// Enqueues one schedule email in the calling mutation's transaction, or
// skips it. Best effort: the in-app notification is the record, so a skip
// never throws. Skipped (warned, without the address or body) when Resend
// can't deliver it (no API key, or test mode with a real address; with the
// dev gate on, only the subject is logged), when SITE_URL is unset (an
// error: a misconfigured deployment), or when the per-org or per-member rate
// limit is spent. Returns whether it was enqueued.
export async function sendScheduleEmail(
  ctx: MutationCtx,
  email: ScheduleEmail,
): Promise<boolean> {
  const base = siteUrl();
  if (base === null) {
    console.error("Schedule email not sent: SITE_URL is not set");
    return false;
  }
  const content =
    email.kind === "shiftsPublished"
      ? scheduleDigestContent(
          email.home,
          email.weekStartDate,
          email.shifts,
          myShiftsLink(email.orgSlug, email.weekStartDate, base),
        )
      : shiftChangeContent(email, email.home, myShiftsLink(email.orgSlug, email.weekDate, base));

  return await deliverNoticeEmail(ctx, email, content);
}

// The sending rules every notice email shares (schedule and time off):
// skipped (warned, without the address or body) when Resend can't deliver
// it (with the dev gate on, only the subject is logged) or when the per-org
// or per-member rate limit is spent; one email per notification row
// (idempotency key "notification:<id>"). Returns whether it was enqueued.
async function deliverNoticeEmail(
  ctx: MutationCtx,
  email: {
    orgId: Id<"orgs">;
    memberId: Id<"members">;
    to: string;
    notificationId: Id<"notifications">;
  },
  content: { subject: string; text: string },
): Promise<boolean> {
  const delivery = deliveryFor(email.to, resendTestMode());
  if (!delivery.deliverable) {
    if (delivery.devLogging) {
      console.log(`[DEV_LOG_AUTH_LINKS] schedule email not sent (test mode): ${content.subject}`);
    } else {
      console.warn("Schedule email not sent: Resend can't deliver it (no API key, or test mode)");
    }
    return false;
  }
  // The org cap first, so a send it refuses doesn't spend the member's token.
  for (const [limit, key] of [
    ["shiftEmailOrg", email.orgId],
    ["shiftEmailMember", email.memberId],
  ] as const) {
    const { ok } = await rateLimiter.limit(ctx, limit, { key });
    if (!ok) {
      console.warn(`Schedule email not sent: ${limit} rate limit`);
      return false;
    }
  }
  await enqueue(ctx, delivery, {
    to: email.to,
    ...content,
    idempotencyKey: `notification:${email.notificationId}`,
  });
  return true;
}

export type TimeOffEmail = {
  kind: "timeOff";
  orgId: Id<"orgs">;
  orgSlug: string;
  memberId: Id<"members">;
  // Normalized, verified.
  to: string;
  notificationId: Id<"notifications">;
  notice: TimeOffNoticeFields;
};

// A time-off notice by email (Step 7b): the same one line the app shows,
// and the link the notice opens (lib/notificationText.ts noticeLink).
// Prints the requester's name and dates only: never the request's note.
// Same sending rules as sendScheduleEmail. Returns whether it was enqueued.
export async function sendTimeOffEmail(ctx: MutationCtx, email: TimeOffEmail): Promise<boolean> {
  const base = siteUrl();
  if (base === null) {
    console.error("Time-off email not sent: SITE_URL is not set");
    return false;
  }
  const { title, body } = timeOffNoticeText(email.notice);
  const link = `${base}${noticeLink({ kind: email.notice.kind }, email.orgSlug)}`;
  const prompt = email.notice.kind === "timeOffDecided" ? "See your time off:" : "Review it:";
  return await deliverNoticeEmail(ctx, email, {
    subject: title,
    text: [body, "", prompt, link, "", "Home"].join("\n"),
  });
}

export type PunchEmail = {
  kind: "missedClockOut";
  orgId: Id<"orgs">;
  orgSlug: string;
  memberId: Id<"members">;
  // Normalized, verified.
  to: string;
  home: NoticeHome;
  notificationId: Id<"notifications">;
  clockInAt: number;
};

// "You're still clocked in at Maple House" (Step 8a): the in-app line, then
// the Dash link where the clock card asks "When did you leave?". Never a
// note. Same sending rules as sendScheduleEmail. Returns whether it was
// enqueued.
export async function sendPunchEmail(ctx: MutationCtx, email: PunchEmail): Promise<boolean> {
  const base = siteUrl();
  if (base === null) {
    console.error("Clock-out email not sent: SITE_URL is not set");
    return false;
  }
  const { body } = punchNoticeText({ kind: email.kind, clockInAt: email.clockInAt }, email.home);
  const link = `${base}${noticeLink({ kind: email.kind }, email.orgSlug)}`;
  return await deliverNoticeEmail(ctx, email, {
    subject: `You're still clocked in at ${email.home.name}`,
    text: [body, "", "Open Home to clock out or say when you left:", link, "", "Home"].join("\n"),
  });
}
