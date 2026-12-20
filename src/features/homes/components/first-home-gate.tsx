"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { useCurrentOrg } from "@/features/orgs/components/current-org-provider";
import { useCurrentHome } from "./current-home-provider";

interface FirstHomeGateProps {
  // Shown to admins while homes load and while redirecting.
  fallback: ReactNode;
  children: ReactNode;
}

// Sends an admin whose org has no active homes to /onboarding/home. This is
// how a just-approved org reaches its next step: the pending screen is
// replaced by the shell the moment resolveSlug turns active, so the redirect
// has to live here, where that transition lands.
//
// Admins only. Staff can't add homes, and /onboarding/home sends non-admins
// back to "/" -> Dash -> here, which would loop. Admins wait for homes.list
// so nobody is redirected on a value that's still loading.
export const FirstHomeGate = ({ fallback, children }: FirstHomeGateProps) => {
  const router = useRouter();
  const { role } = useCurrentOrg();
  const { homes } = useCurrentHome();
  const isAdmin = role === "admin";
  const needsFirstHome = isAdmin && homes !== undefined && homes.length === 0;

  useEffect(() => {
    if (needsFirstHome) router.replace("/onboarding/home");
  }, [needsFirstHome, router]);

  if (isAdmin && (homes === undefined || needsFirstHome)) return fallback;
  return children;
};
