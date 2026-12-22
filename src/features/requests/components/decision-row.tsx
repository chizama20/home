"use client";

import type { ReactNode, RefObject } from "react";

import { Button } from "@/components/ui/button";

type Decision = "approve" | "deny";

interface DecisionRowProps {
  // What was asked: who, any reason or note, when it came in.
  children: ReactNode;
  // The id the row's error line takes (unique per request).
  errorId: string;
  error: string | null;
  approve: { label: string; ariaLabel: string };
  // For a caller that hands focus back to Approve (the time-off dialog).
  approveRef?: RefObject<HTMLButtonElement | null>;
  // Approve opens a dialog rather than answering at once.
  approveOpensDialog?: boolean;
  denyAriaLabel: string;
  // Which answer is being sent, if any (both buttons disable meanwhile).
  deciding: Decision | null;
  busy: boolean;
  onDecide: (decision: Decision) => void;
}

// One request in the admin inbox, with Approve and Deny side by side (they
// wrap on a phone when Approve's words are long; 44px tall there). The
// row's refusal shows under its text and describes both buttons. The one
// layout for every kind of request.
export const DecisionRow = ({
  children,
  errorId,
  error,
  approve,
  approveRef,
  approveOpensDialog = false,
  denyAriaLabel,
  deciding,
  busy,
  onDecide,
}: DecisionRowProps) => (
  <li className="flex flex-col gap-2 rounded-md bg-muted/50 px-3 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
    <div className="min-w-0 space-y-0.5">
      {children}
      {error !== null && (
        <p id={errorId} role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      )}
    </div>
    <div className="flex shrink-0 flex-wrap gap-2">
      <Button
        ref={approveRef}
        data-decide-approve=""
        size="lg"
        className="h-11 flex-auto sm:flex-none md:h-8"
        onClick={() => onDecide("approve")}
        disabled={busy}
        aria-label={approve.ariaLabel}
        aria-haspopup={approveOpensDialog ? "dialog" : undefined}
        aria-describedby={error !== null ? errorId : undefined}
      >
        {deciding === "approve" ? "Approving…" : approve.label}
      </Button>
      <Button
        variant="outline"
        size="lg"
        className="h-11 flex-auto sm:flex-none md:h-8"
        onClick={() => onDecide("deny")}
        disabled={busy}
        aria-label={denyAriaLabel}
        aria-describedby={error !== null ? errorId : undefined}
      >
        {deciding === "deny" ? "Denying…" : "Deny"}
      </Button>
    </div>
  </li>
);
