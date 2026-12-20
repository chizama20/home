import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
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
});
