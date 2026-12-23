import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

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
  authEmailGlobal: { kind: "token bucket", rate: 100, period: HOUR, capacity: 100 },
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
  // Resident file fetches through POST /resident-files, keyed by memberId.
  residentFileFetch: { kind: "token bucket", rate: 600, period: HOUR, capacity: 600 },
});
