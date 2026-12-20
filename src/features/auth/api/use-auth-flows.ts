import { useMemo } from "react";
import { useAuthActions } from "@convex-dev/auth/react";

import { signInUrl } from "@/lib/safe-redirect";

// Set for the rest of the page's life once sign-out starts (it ends in a
// full page load). CurrentOrgProvider checks it so its "session ended"
// redirect doesn't race the sign-out and carry this page into the next
// person's sign-in as ?redirectTo= (shared house devices).
let signingOut = false;

export const isSigningOut = () => signingOut;

// Every Convex Auth call the app makes, in one place (contract:
// convex/auth.ts). Each sign-in call resolves `signingIn`: true when the
// person is now signed in, false when a code was sent instead. Errors
// reject; map them with getAuthError (../lib/auth-error.ts).
export const useAuthFlows = () => {
  const { signIn, signOut } = useAuthActions();

  return useMemo(() => {
    const password = (params: Record<string, string>) =>
      signIn("password", params).then((result) => result.signingIn);

    return {
      // false: the email isn't verified yet and a code was sent.
      signIn: (email: string, pass: string) =>
        password({ flow: "signIn", email, password: pass }),
      // false (normally): the account exists and a verification code was sent.
      signUp: (args: { email: string; password: string; firstName: string; lastName: string }) =>
        password({ flow: "signUp", ...args }),
      verifyEmail: (email: string, code: string) =>
        password({ flow: "email-verification", email, code }),
      resendVerification: (email: string) =>
        password({ flow: "email-verification", email }),
      // Always false, whether or not the account exists.
      requestPasswordReset: (email: string) => password({ flow: "reset", email }),
      resetPassword: (email: string, code: string, newPassword: string) =>
        password({ flow: "reset-verification", email, code, newPassword }),
      // Leaves the page for Google; Convex Auth re-checks redirectTo against
      // SITE_URL on the way back.
      google: (redirectTo: string) => signIn("google", { redirectTo }),
      // A full page load, not router.replace, so every cached query is
      // cleared. It goes to /auth even if signOut() fails; the proxy sends a
      // still-valid session back into the app. `returnTo` comes back after
      // the next sign-in (the invite page's "Switch account"); leave it out
      // everywhere else, so one person's page never carries into the next
      // person's sign-in on a shared device.
      signOut: (returnTo?: string) => {
        signingOut = true;
        const next = returnTo === undefined ? "/auth" : signInUrl(returnTo);
        void signOut().finally(() => window.location.replace(next));
      },
    };
  }, [signIn, signOut]);
};
