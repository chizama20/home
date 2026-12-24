"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { AccountFrame } from "./account-frame";

// Shown at "/" to someone with no active membership whose access to one or
// more orgs was ended by an admin (PLAN.md §11, Dec 20). Not onboarding:
// they most likely want back in, not a new org. Creating one stays possible
// through a small link, since only an active membership blocks it.
export const AccessEndedScreen = ({ orgNames }: { orgNames: readonly string[] }) => {
  const { signOut } = useAuthFlows();
  const [only] = orgNames;
  const several = orgNames.length > 1;

  return (
    <AccountFrame>
      <h1 className="text-xl font-semibold break-words">
        {several
          ? "You no longer have access to these organizations"
          : `You no longer have access to ${only}`}
      </h1>
      {several && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm break-words">
          {orgNames.map((name, i) => (
            <li key={i}>{name}</li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-sm text-muted-foreground">
        An admin ended your access. If that&apos;s a mistake, ask them to reactivate
        you. This page updates on its own when they do.
      </p>
      <Button size="lg" className="mt-6 h-11 w-full sm:w-auto" onClick={() => signOut()}>
        Sign out
      </Button>
      <p className="mt-6 text-sm text-muted-foreground">
        Starting your own?{" "}
        <Link
          href="/onboarding"
          className="-my-3.5 inline-flex rounded-sm py-3.5 font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Create an organization
        </Link>
      </p>
    </AccountFrame>
  );
};
