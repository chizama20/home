import { UserButton } from "@/features/auth/components/user-button";
import type { InactiveOrg } from "./current-org-provider";

interface OrgInactiveStateProps {
  org: InactiveOrg;
}

const copyFor = (status: InactiveOrg["status"]) => {
  switch (status) {
    case "rejected":
      return {
        label: "Not approved",
        description: "This organization wasn't approved.",
      };
    case "suspended":
      return {
        label: "Suspended",
        description: "Access to this organization has been suspended.",
      };
    default:
      return {
        label: "Pending review",
        description:
          "We're reviewing this organization. You'll get access once it's approved.",
      };
  }
};

// Shown instead of the app shell when the org behind the URL isn't approved.
export const OrgInactiveState = ({ org }: OrgInactiveStateProps) => {
  const { label, description } = copyFor(org.status);

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex h-14 items-center justify-end border-b border-border bg-card px-4">
        <UserButton />
      </header>
      <main className="flex flex-1 justify-center px-4 py-8 sm:py-16">
        <div className="w-full max-w-md">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <h1 className="mt-1 text-xl font-semibold">{org.name}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{description}</p>
          {org.reviewNote ? (
            <div className="mt-6 rounded-lg border border-border bg-card p-4">
              <h2 className="text-sm font-medium">Reviewer note</h2>
              <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">
                {org.reviewNote}
              </p>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
};
