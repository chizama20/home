"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { safeRedirect } from "@/lib/safe-redirect";
import type { AuthStepProps, AuthView } from "../types";
import { ResetPasswordCard } from "./reset-password-card";
import { SignInCard } from "./sign-in-card";
import { SignUpCard } from "./sign-up-card";
import { VerifyEmailCard } from "./verify-email-card";

interface AuthScreenProps {
  // Raw ?redirectTo= from the URL; validated with safeRedirect before use.
  redirectTo?: string;
}

export const AuthScreen = ({ redirectTo }: AuthScreenProps) => {
  const router = useRouter();
  const [view, setView] = useState<AuthView>({ step: "signIn" });
  const [email, setEmail] = useState("");
  const [hasMoved, setHasMoved] = useState(false);

  const destination = () => safeRedirect(redirectTo, window.location.origin);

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
    <div className="flex h-full items-center justify-center bg-sidebar px-4 py-8 dark:bg-background">
      <div className="w-full max-w-md">
        {view.step === "signIn" && <SignInCard {...stepProps} />}
        {view.step === "signUp" && <SignUpCard {...stepProps} />}
        {view.step === "verify" && (
          <VerifyEmailCard {...stepProps} email={view.email} from={view.from} />
        )}
        {view.step === "reset" && <ResetPasswordCard {...stepProps} />}
      </div>
    </div>
  );
};
