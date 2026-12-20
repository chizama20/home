import type { ReactNode } from "react";

// The full-page backdrop behind the sign-in cards and the invite page, so
// following an invite link into sign-up feels like one flow.
export const AuthFrame = ({ children }: { children: ReactNode }) => (
  <div className="flex h-full items-center justify-center bg-sidebar px-4 py-8 dark:bg-background">
    <div className="w-full max-w-md">{children}</div>
  </div>
);
