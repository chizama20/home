import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { rateLimitedError } from "./errors";

// Every named rate limit in the app (convex/_generated/ai/guidelines.md:80:
// per-key quotas use @convex-dev/rate-limiter, never hand-rolled counters).
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  // Requests that issue a new code without proving anything (password reset,
  // verification resend), keyed by normalized email. Checked in convex/auth.ts
  // before Convex Auth replaces the outstanding code, so a stranger can't
  // keep invalidating someone's code (code-replacement DoS).
  authCodeRequest: { kind: "token bucket", rate: 5, period: HOUR, capacity: 5 },
  // Every verification and reset code email, keyed by normalized email. The
  // backstop for sends that authCodeRequest doesn't see (sign-up, and sign-in
  // to an unverified account, both of which need the password). Above
  // authCodeRequest so a normal reset/resend never hits it first.
  authEmail: { kind: "token bucket", rate: 10, period: HOUR, capacity: 10 },
  // All code emails together (no key): caps what many addresses can cost in
  // Resend quota and sender reputation.
  // Sign-up and unverified sign-in only: reset and resend codes (which need
  // no password) spend authResetGlobal instead, so a flood of them can't
  // block new accounts.
  authEmailGlobal: { kind: "token bucket", rate: 100, period: HOUR, capacity: 100 },
  // Every reset and verification-resend code request together (no key).
  // Spent in convex/auth.ts's Password wrapper, after authCodeRequest.
  authResetGlobal: { kind: "token bucket", rate: 100, period: HOUR, capacity: 100 },
  // Invite emails per org (invites.create and invites.resend), keyed by
  // orgId: caps what one org can cost in Resend quota and reputation.
  inviteSend: { kind: "token bucket", rate: 30, period: HOUR, capacity: 30 },
  // Sends of one invite, keyed by inviteId: at most one a minute (create
  // spends it too, so create + an immediate resend is refused)...
  inviteResendCooldown: { kind: "token bucket", rate: 1, period: MINUTE, capacity: 1 },
  // ...and ten a day.
  inviteResendDaily: { kind: "token bucket", rate: 10, period: DAY, capacity: 10 },
  // Accepts per user, keyed by userId. Defence in depth only: a rejected
  // accept throws, which rolls its token back (the limiter is transactional),
  // so only successful accepts count. Guessing a 256-bit token isn't
  // feasible, so failed attempts don't need counting.
  inviteAccept: { kind: "token bucket", rate: 10, period: HOUR, capacity: 10 },
  // Schedule emails (publish digests and shift-change notices, Step 6b),
  // keyed by orgId: caps what one org's edits can cost in Resend quota. A
  // limited email is skipped, never retried; the in-app notification stays.
  shiftEmailOrg: { kind: "token bucket", rate: 300, period: HOUR, capacity: 300 },
  // ...and keyed by memberId, so repeated edits can't flood one inbox.
  shiftEmailMember: { kind: "token bucket", rate: 20, period: HOUR, capacity: 20 },
  // Resident document upload URLs (Step 10b), keyed by memberId.
  residentUpload: { kind: "token bucket", rate: 60, period: HOUR, capacity: 60 },
  // Resident profile opens (residents.openProfile, and openList when it
  // writes a list row), keyed by memberId. Spent before the access row, so
  // a refused open logs nothing (the throw rolls everything back).
  residentOpen: { kind: "token bucket", rate: 240, period: HOUR, capacity: 60 },
  // Resident file fetches through POST /resident-files, keyed by memberId:
  // inline views...
  residentFileView: { kind: "token bucket", rate: 300, period: HOUR, capacity: 60 },
  // ...and downloads (admins only).
  residentFileDownload: { kind: "token bucket", rate: 60, period: HOUR, capacity: 20 },
  // All of one org's file fetches, keyed by orgId: the backstop against
  // many members' tokens being used to pull the whole file store.
  residentFileOrg: { kind: "token bucket", rate: 2000, period: HOUR, capacity: 2000 },
  // Staff requests that notify admins (timeOff.request, shiftRequests.claim
  // and .drop, punchCorrections.request), one shared bucket keyed by
  // memberId.
  staffRequest: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
  // Clock-ins (punches.clockIn), keyed by memberId.
  punchClock: { kind: "token bucket", rate: 20, period: HOUR, capacity: 6 },
});

export const STAFF_REQUEST_LIMIT_MESSAGE =
  "You've sent a lot of requests. Wait a while, then try again.";

type MemberLimit = "residentOpen" | "staffRequest" | "punchClock";

// Spends one token of a per-member limit in a mutation; throws RATE_LIMITED
// (with retryAfter) when out. The limiter writes in the caller's
// transaction, so a call that throws later, for any reason, gets its token
// back: only calls that succeed count.
export async function spendMemberLimit(
  ctx: MutationCtx,
  name: MemberLimit,
  memberId: string,
  message: string,
): Promise<void> {
  const { ok, retryAfter } = await rateLimiter.limit(ctx, name, { key: memberId });
  if (!ok) throw rateLimitedError(message, retryAfter);
}
