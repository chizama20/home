import { useMemo } from "react";
import { useAuthActions } from "@convex-dev/auth/react";

// Every Convex Auth call the auth screens make, in one place (contract:
// convex/auth.ts). Each resolves `signingIn`: true when the person is now
// signed in, false when a code was sent instead. Errors reject; map them
// with getAuthError (../lib/auth-error.ts).
export const useAuthFlows = () => {
  const { signIn } = useAuthActions();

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
    };
  }, [signIn]);
};
