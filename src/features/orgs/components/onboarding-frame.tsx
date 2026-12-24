import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { AccountFrame } from "./account-frame";

interface OnboardingFrameProps {
  title: string;
  description: string;
  children: ReactNode;
}

// The page around each onboarding form: account menu, title, one card.
export const OnboardingFrame = ({ title, description, children }: OnboardingFrameProps) => (
  <AccountFrame>
    <h1 className="text-xl font-semibold">{title}</h1>
    <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    <div className="mt-6 rounded-lg border border-border bg-card p-4 sm:p-6">{children}</div>
  </AccountFrame>
);

// A loading form shaped like the real one: label + input per field (plus a
// hint line where the field has one), then the submit button.
export const OnboardingFormSkeleton = ({
  fields,
}: {
  fields: readonly ("plain" | "hint")[];
}) => (
  <div className="space-y-5" aria-busy="true">
    <span role="status" className="sr-only">
      Loading
    </span>
    {fields.map((field, i) => (
      <div key={i} className="space-y-1.5">
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-11 w-full" />
        {field === "hint" && <Skeleton className="h-4 w-48" />}
      </div>
    ))}
    <Skeleton className="h-11 w-full" />
  </div>
);
