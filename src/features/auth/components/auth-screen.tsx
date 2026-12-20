"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { inviteTokenFromPath } from "@/features/invites/lib/invite-path";
import { safeRedirect } from "@/lib/safe-redirect";
import type { AuthStepProps, AuthView } from "../types";
import { AuthFrame } from "./auth-frame";
import { ResetPasswordCard } from "./reset-password-card";
import { SignInCard } from "./sign-in-card";
import { SignUpCard } from "./sign-up-card";
import { VerifyEmailCard } from "./verify-email-card";

interface AuthScreenProps {
  // Raw ?redirectTo= from the URL; validated with safeRedirect before use.
  redirectTo?: string;
  // ?view=signUp: open on the create-account form (the invite page's
  // "Create account" link).
  startOnSignUp: boolean;
}

export const AuthScreen = ({ redirectTo, startOnSignUp }: AuthScreenProps) => {
  const router = useRouter();
  const [view, setView] = useState<AuthView>({ step: startOnSignUp ? "signUp" : "signIn" });
  const [email, setEmail] = useState("");
  const [hasMoved, setHasMoved] = useState(false);

  const destination = () => safeRedirect(redirectTo, window.location.origin);
  // Only for the sign-up email hint; the redirect itself goes through
  // safeRedirect.
  const inviteToken = inviteTokenFromPath(redirectTo);

  const stepProps: AuthStepProps = {
    email,
    autoFocus: hasMoved,
    destination,
    onSignedIn: () => router.replace(destination()),
    onViewChange: (next, nextEmail) => {
      setEmail(nextEmail);
      setView(next);
      setHasMoved(true);
    },
  };

  return (
    <AuthFrame>
      {view.step === "signIn" && <SignInCard {...stepProps} />}
      {view.step === "signUp" && <SignUpCard {...stepProps} inviteToken={inviteToken} />}
      {view.step === "verify" && (
        <VerifyEmailCard {...stepProps} email={view.email} from={view.from} />
      )}
      {view.step === "reset" && <ResetPasswordCard {...stepProps} />}
    </AuthFrame>
  );
};
