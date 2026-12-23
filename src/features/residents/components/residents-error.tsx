"use client";

import { Component, type ReactNode } from "react";
import { TriangleAlertIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAuthFlows } from "@/features/auth/api/use-auth-flows";
import { getErrorCode, getErrorMessage } from "@/lib/errors";

// What failed while opening or reading resident data, and the one way
// forward: open it again (a lost view grant, FORBIDDEN), sign in again
// (UNAUTHENTICATED), close a resident who is gone (NOT_FOUND), or try
// again. Never the raw error.

export type ResidentsErrorScope = "list" | "resident" | "accessLog";

interface ResidentsErrorProps {
  error: unknown;
  what: ResidentsErrorScope;
  onRetry: () => void;
  // A resident: closing the profile is the way out of NOT_FOUND.
  onClose?: () => void;
}

type Outcome = { message: string; action: string; run: () => void };

export const ResidentsError = ({ error, what, onRetry, onClose }: ResidentsErrorProps) => {
  const { signOut } = useAuthFlows();
  const code = getErrorCode(error);

  const outcome = ((): Outcome => {
    if (code === "UNAUTHENTICATED") {
      return { message: "Your session has ended. Sign in again.", action: "Sign in again", run: () => signOut() };
    }
    if (what === "accessLog" && code === "FORBIDDEN") {
      return { message: "Only admins can see the access log.", action: "Try again", run: onRetry };
    }
    if (code === "FORBIDDEN") {
      return what === "list"
        ? { message: "This list was closed to protect residents' privacy.", action: "Open the list again", run: onRetry }
        : { message: "This record was closed to protect the resident's privacy.", action: "Open the resident again", run: onRetry };
    }
    if (code === "NOT_FOUND" && what === "resident" && onClose) {
      return { message: "This resident isn't available anymore.", action: "Close", run: onClose };
    }
    if (code === "NOT_FOUND") {
      return { message: "This home's residents aren't available.", action: "Try again", run: onRetry };
    }
    return {
      message: getErrorMessage(error, "Couldn't load resident information. Try again."),
      action: "Try again",
      run: onRetry,
    };
  })();

  return (
    <div role="alert" className="space-y-3 rounded-lg border border-border bg-card p-4">
      <p className="flex items-start gap-2 text-sm">
        <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
        {outcome.message}
      </p>
      <Button size="lg" className="h-11 md:h-8" onClick={outcome.run}>
        {outcome.action}
      </Button>
    </div>
  );
};

interface BoundaryProps {
  what: ResidentsErrorScope;
  onClose?: () => void;
  children: ReactNode;
}

type BoundaryState = { error: unknown; failed: boolean };

// Mirrors useGrant: one automatic re-open per minute on FORBIDDEN (a grant
// lost to a session refresh race), then the error state.
const AUTO_REOPEN_EVERY_MS = 60_000;

// Catches a resident query that throws (a lost grant, an ended session,
// a removed record) so the rest of the page stays. Resetting remounts the
// children, which open their grant again before reading.
export class ResidentsBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null, failed: false };
  private lastAutoReopen = 0;

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown) {
    const now = Date.now();
    if (getErrorCode(error) === "FORBIDDEN" && now - this.lastAutoReopen > AUTO_REOPEN_EVERY_MS) {
      this.lastAutoReopen = now;
      this.setState({ error: null, failed: false });
    }
  }

  render() {
    if (this.state.failed) {
      return (
        <ResidentsError
          error={this.state.error}
          what={this.props.what}
          onClose={this.props.onClose}
          onRetry={() => this.setState({ error: null, failed: false })}
        />
      );
    }
    return this.props.children;
  }
}
