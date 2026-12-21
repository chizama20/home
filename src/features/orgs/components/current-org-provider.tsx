"use client";

import { createContext, use, useEffect, useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useConvexAuth } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { isSigningOut } from "@/features/auth/api/use-auth-flows";
import { signInUrl } from "@/lib/safe-redirect";

import type { api } from "../../../../convex/_generated/api";
import { useLastOrg } from "../api/use-last-org";
import { useResolveSlug } from "../api/use-resolve-slug";
import { OrgInactiveState } from "./org-inactive-state";

type ResolvedOrg = NonNullable<FunctionReturnType<typeof api.orgs.resolveSlug>>;

export type CurrentOrg = Extract<ResolvedOrg, { kind: "active" }> & {
  slug: string;
};

export type InactiveOrg = Extract<ResolvedOrg, { kind: "inactive" }>;

const CurrentOrgContext = createContext<CurrentOrg | null>(null);

interface CurrentOrgProviderProps {
  slug: string;
  // Shown while the org loads, while signing out, and while redirecting away.
  fallback: ReactNode;
  children: ReactNode;
}

// Resolves the org behind the URL once for everything under /[orgSlug].
// Children only render for an active member of an approved org, so they can
// rely on useCurrentOrg() returning an org. Members of an org that isn't
// approved see OrgInactiveState instead. Landing in any org the person
// belongs to (approved or not) makes it their last org on this device.
export const CurrentOrgProvider = ({
  slug,
  fallback,
  children,
}: CurrentOrgProviderProps) => {
  const router = useRouter();
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const { data } = useResolveSlug(slug);
  const { rememberOrg } = useLastOrg();
  const landedOrgId = data?.orgId;

  // The session ended with the tab open (refresh token expired or revoked):
  // queries are skipped and would leave the skeleton up forever. Sign in
  // again and come back here. Not on a deliberate sign-out, which goes to
  // /auth without coming back.
  useEffect(() => {
    if (authLoading || isAuthenticated || isSigningOut()) return;
    const { pathname, search } = window.location;
    router.replace(signInUrl(`${pathname}${search}`));
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    if (landedOrgId !== undefined) rememberOrg(landedOrgId);
  }, [landedOrgId, rememberOrg]);

  // Not a member, no such org, or a non-canonical URL: same answer for all.
  useEffect(() => {
    if (data === null) router.replace("/");
  }, [data, router]);

  const org = useMemo<CurrentOrg | null>(
    () => (data?.kind === "active" ? { ...data, slug } : null),
    [data, slug],
  );

  if (data?.kind === "inactive") return <OrgInactiveState org={data} />;
  if (org === null) return fallback;

  return <CurrentOrgContext value={org}>{children}</CurrentOrgContext>;
};

export const useCurrentOrg = (): CurrentOrg => {
  const org = use(CurrentOrgContext);
  if (org === null) {
    throw new Error("useCurrentOrg must be used inside <CurrentOrgProvider>");
  }
  return org;
};
