import type { ReactNode } from "react";

import { UserButton } from "@/features/auth/components/user-button";

// The page for a signed-in person outside any org (onboarding, access
// ended): the account menu in a top bar, then one narrow column.
export const AccountFrame = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-full flex-col">
    <header className="flex h-14 items-center justify-end border-b border-border bg-card px-4">
      <UserButton />
    </header>
    <main className="flex flex-1 justify-center px-4 py-8 sm:py-16">
      <div className="w-full max-w-md">{children}</div>
    </main>
  </div>
);
