import type { ReactNode } from "react";

// The full-page backdrop behind the sign-in cards and the invite page, so
// following an invite link into sign-up feels like one flow. min-h-full, not
// h-full: when the card is taller than the window (200% zoom, a phone in
// landscape) the frame grows and the page scrolls, instead of centring the
// card past the top edge where it can't be reached.
export const AuthFrame = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-full items-center justify-center bg-sidebar px-4 py-8 dark:bg-background">
    <div className="w-full max-w-md">{children}</div>
  </div>
);
