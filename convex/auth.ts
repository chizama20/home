// Convex Auth v1 (@convex-dev/auth 0.0.100). Everything v1-specific lives
// here and in convex/lib/email.ts so the later v2 migration stays contained
// (research §1.7).
import { convexAuth } from "@convex-dev/auth/server";
import Google, { type GoogleProfile } from "@auth/core/providers/google";
import {
  ConvexCredentials,
  type ConvexCredentialsUserConfig,
} from "@convex-dev/auth/providers/ConvexCredentials";
import { Email } from "@convex-dev/auth/providers/Email";
import { Password } from "@convex-dev/auth/providers/Password";
import type { DataModel } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { isValidEmail, normalizeEmail } from "./lib/emailAddress";
import {
  AUTH_CODE_TTL_MINUTES,
  generateAuthCode,
  markCodeRequest,
  sendAuthCodeEmail,
  type AuthCodePurpose,
} from "./lib/email";
import { appError, rateLimitedError } from "./lib/errors";
import { containsEmailLocalPart, isBreachedPassword } from "./lib/passwordChecks";
import { rateLimiter } from "./lib/rateLimits";
import { meetsPasswordRequirements } from "./passwordRequirements";

const MAX_NAME_LENGTH = 50;

const requireName = (value: unknown, label: string, field: "firstName" | "lastName") => {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) {
    throw appError("VALIDATION", `${label} is required`, field);
  }
  if (name.length > MAX_NAME_LENGTH) {
    throw appError("VALIDATION", `${label} must be ${MAX_NAME_LENGTH} characters or fewer`, field);
  }
  return name;
};

// An OTP email provider for the Password provider's `verify` / `reset`.
// Convex Auth's own Email() helper is used because its `authorize` requires
// the submitted `email` to equal the code's account (Email.ts:44-57), on top
// of 0.0.97's account binding in verifyCodeAndSignIn.ts:187-196.
function otpProvider(id: string, purpose: AuthCodePurpose) {
  return Email({
    id,
    maxAge: AUTH_CODE_TTL_MINUTES * 60,
    generateVerificationToken: generateAuthCode,
    // Convex Auth passes the action ctx as an untyped second argument
    // (signIn.ts:154-172); sendAuthCodeEmail refuses to run without it.
    sendVerificationRequest: (
      { identifier, token }: { identifier: string; token: string },
      ctx?: ActionCtx,
    ) => sendAuthCodeEmail(ctx, purpose, identifier, token),
  });
}

const password = Password<DataModel>({
  verify: otpProvider("password-verify", "verify"),
  reset: otpProvider("password-reset", "reset"),
  validatePasswordRequirements: (password) => {
    if (!meetsPasswordRequirements(password)) {
      throw appError("VALIDATION", "Password does not meet the requirements", "password");
    }
  },
  profile(params): { email: string } & Record<string, string> {
    const email = normalizeEmail(params.email);
    if (!isValidEmail(email)) {
      throw appError("VALIDATION", "Enter a valid email address", "email");
    }
    // Convex Auth reads params.email directly when it issues and checks
    // codes (signIn.ts:137, verifyCodeAndSignIn.ts:60, Email.ts:50), and
    // this same object is passed on to those steps (Password.ts:136-242).
    // Writing the normalized value back keeps the account id, the code's
    // email and the users row identical whatever case the user typed.
    params.email = email;

    // Names are only sent when creating an account.
    if (params.flow !== "signUp") {
      return { email };
    }

    const firstName = requireName(params.firstName, "First name", "firstName");
    const lastName = requireName(params.lastName, "Last name", "lastName");

    return {
      email,
      firstName,
      lastName,
      name: `${firstName} ${lastName}`,
    };
  },
});

// The Password provider, wrapped for three things Convex Auth doesn't do.
//
// 1. Code-request limits (authCodeRequest per email, then authResetGlobal
//    for all of them, lib/rateLimits.ts). A reset, or a
//    verification resend (email-verification with no code), replaces the
//    account's outstanding code (Password.ts:166-216). Without a limit a
//    stranger who knows an email could keep invalidating its owner's code.
//    The check runs before Password, so a refused request leaves the
//    existing code in place. A limited reset answers like a sent code (see
//    2); a limited resend throws RATE_LIMITED.
//    Not fixable here: Convex Auth locks an account's code sign-in after 10
//    wrong codes in an hour (DEFAULT_MAX_SIGN_IN_ATTEMPTS_PER_HOUR,
//    server/implementation/rateLimit.ts:4), so a stranger can still deny one
//    email's code sign-in for an hour. Accepted (Dec 20 review).
//
// 2. Consistent reset response. Password's `reset` flow throws
//    "InvalidAccountId" for an email without a password account
//    (Password.ts:175-178 -> retrieveAccount in server/implementation/index.ts).
//    Returning null instead gives the client exactly what a sent code gives:
//    `{ tokens: null }`, i.e. `signingIn: false`. This only makes the reset
//    request itself uninformative: sign-up still throws AccountAlreadyExists,
//    email-verification behaves differently for unknown emails, and response
//    timing differs, so account existence is not hidden overall.
//
// 3. New-password checks (sign-up and reset-verification), run only once
//    the password meets the composition rules, so those keep their own
//    message, and before Password so a reset code isn't used up: refuse a
//    password containing the email's local part, then one Have I Been
//    Pwned lists (lib/passwordChecks.ts; fails open when HIBP can't answer).
//
// ConvexCredentials keeps the provider config under `options`
// (ConvexCredentials.ts:106, "@ts-expect-error Internal"). That is internal,
// so check it here: a library change then fails the deploy (module
// evaluation) instead of the first sign-in. The regression tests in
// auth.test.ts pin the behavior to 0.0.100.
const passwordOptions = (
  password as unknown as {
    options?: Partial<ConvexCredentialsUserConfig<DataModel>>;
  }
).options;
const passwordAuthorize = passwordOptions?.authorize;
if (typeof passwordAuthorize !== "function") {
  throw new Error(
    "Convex Auth's Password provider no longer exposes options.authorize; " +
      "update the Password wrapper in convex/auth.ts.",
  );
}
// See 3 above.
async function checkNewPassword(password: string, email: string): Promise<void> {
  if (containsEmailLocalPart(password, email)) {
    throw appError("VALIDATION", "Your password can't include the first part of your email.", "password");
  }
  if ((await isBreachedPassword(password)) === true) {
    throw appError(
      "VALIDATION",
      "This password has appeared in a data breach. Choose a different one.",
      "password",
    );
  }
}

const hardenedPassword = ConvexCredentials<DataModel>({
  ...passwordOptions,
  authorize: async (params, ctx) => {
    const requestsCode =
      (params.flow === "reset" || params.flow === "email-verification") &&
      params.code === undefined;
    const email =
      typeof params.email === "string" ? normalizeEmail(params.email) : "";
    // A malformed email skips the limits; Password's profile() rejects it.
    if (requestsCode && isValidEmail(email)) {
      for (const [limit, key, message] of [
        ["authCodeRequest", email, "Too many codes were requested for this email. Try again later."],
        ["authResetGlobal", undefined, "We can't send codes right now. Try again later."],
      ] as const) {
        const { ok, retryAfter } = await rateLimiter.limit(ctx, limit, { key });
        if (ok) continue;
        if (params.flow === "reset") {
          console.warn(`Password reset code not sent: ${limit} rate limit`);
          return null;
        }
        throw rateLimitedError(message, retryAfter);
      }
      // This send is paid for by authResetGlobal, not authEmailGlobal.
      markCodeRequest(ctx);
    }
    const newPassword =
      params.flow === "signUp"
        ? params.password
        : params.flow === "reset-verification"
          ? params.newPassword
          : undefined;
    if (typeof newPassword === "string" && meetsPasswordRequirements(newPassword)) {
      await checkNewPassword(newPassword, email);
    }
    try {
      return await passwordAuthorize(params, ctx);
    } catch (error) {
      if (
        params.flow === "reset" &&
        error instanceof Error &&
        error.message === "InvalidAccountId"
      ) {
        return null;
      }
      throw error;
    }
  },
});

// Exported for auth.test.ts. Refuses a Google account whose email Google
// hasn't verified: it must never sign in, create a user, or link to one
// (an invite or a password account with that email). Convex Auth's OAuth
// callback catches the throw, logs it and redirects back without a session
// (dist/server/implementation/index.js:225-227), so the person sees only
// that they're still signed out; the message is for the logs.
export function googleProfileToUser(googleProfile: GoogleProfile) {
  if (googleProfile.email_verified !== true) {
    throw appError(
      "FORBIDDEN",
      "Google hasn't verified this account's email. Sign in with email and password instead.",
    );
  }
  return {
    id: googleProfile.sub,
    name: googleProfile.name,
    firstName: googleProfile.given_name,
    lastName: googleProfile.family_name,
    email: normalizeEmail(googleProfile.email),
    // Checked above. Stated explicitly because Convex Auth treats an OAuth
    // email as verified only when this isn't false (users.ts:74-77).
    emailVerified: true,
    // No image: the profile picture URL is personal data the app never
    // shows, so it isn't stored (Step 10c).
  };
}

// Sessions end after 12 hours without a token refresh, and after 7 days
// whatever happens (docs/step-10-phase0-domain-model.md §9.1). In code so dev
// and prod can't drift. Config names from @convex-dev/auth 0.0.100
// (dist/server/types.d.ts session.*; used in implementation/sessions.js:43
// and refreshTokens.js:6). The client idle tracker covers open tabs.
export const SESSION_INACTIVE_MS = 12 * 60 * 60 * 1000;
export const SESSION_TOTAL_MS = 7 * 24 * 60 * 60 * 1000;

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Google({ profile: googleProfileToUser }),
    hardenedPassword,
  ],
  session: {
    inactiveDurationMs: SESSION_INACTIVE_MS,
    totalDurationMs: SESSION_TOTAL_MS,
  },
});
