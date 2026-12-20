// All outgoing email: the Resend client, the templates, and the dev-only
// code logging. Rule (PLAN.md §11, Dec 20): no resident data / PHI in any
// email, ever. Resend won't sign a BAA. Templates take only what they print.
import { Resend } from "@convex-dev/resend";
import { AUTH_CODE_LENGTH, AUTH_CODE_TTL_MINUTES } from "../authCodes";
import { components } from "../_generated/api";
import { env, type ActionCtx } from "../_generated/server";
import { normalizeEmail } from "./emailAddress";
import { rateLimitedError } from "./errors";
import { rateLimiter } from "./rateLimits";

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

// Dev-only logging of auth codes (and invite links from Step 5.1) to the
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

  // Per email first, then the global cap (lib/rateLimits.ts).
  const allowed =
    (await allowSend(ctx, purpose, "authEmail", to, PER_EMAIL_LIMIT_MESSAGE)) &&
    (await allowSend(ctx, purpose, "authEmailGlobal", undefined, GLOBAL_LIMIT_MESSAGE));
  if (!allowed) return;

  const devLogging = devEmailLoggingEnabled({
    flag: env.DEV_LOG_AUTH_LINKS,
    cloudUrl: env.CONVEX_CLOUD_URL,
    testMode,
  });
  if (devLogging) {
    console.log(`[DEV_LOG_AUTH_LINKS] ${purpose} code for ${to}: ${code}`);
  }

  const apiKey = env.RESEND_API_KEY ?? "";
  const deliverable = apiKey !== "" && (!testMode || isResendTestAddress(to));
  if (devLogging && !deliverable) {
    // The logged code is the only copy; Resend would refuse this send.
    return;
  }

  const { subject, text } = authCodeEmail(purpose, code);
  await new Resend(components.resend, { apiKey, testMode }).sendEmail(ctx, {
    from: env.EMAIL_FROM ?? DEFAULT_FROM,
    to,
    subject,
    text,
  });
}
