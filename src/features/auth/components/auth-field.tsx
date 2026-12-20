import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

interface AuthFieldProps extends Omit<ComponentProps<"input">, "id"> {
  id: string;
  label: string;
  error?: string | null;
  // Extra text the input is described by (e.g. password requirements). Pass
  // nothing rather than an element that renders nothing: a set hint is
  // always wired into aria-describedby.
  hint?: ReactNode;
  // Sits at the end of the label row (e.g. "Forgot password?").
  labelAction?: ReactNode;
  // Further ids that describe the input, read before the error and hint.
  describedBy?: string;
}

// A labelled input with its error under it, wired for screen readers.
export const AuthField = ({
  id,
  label,
  error,
  hint,
  labelAction,
  describedBy,
  className,
  ...props
}: AuthFieldProps) => {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const ariaDescribedBy =
    [describedBy, error ? errorId : null, hint ? hintId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {labelAction}
      </div>
      <Input
        id={id}
        aria-invalid={!!error}
        aria-describedby={ariaDescribedBy}
        className={cn("h-11", className)}
        {...props}
      />
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
      {hint && <div id={hintId}>{hint}</div>}
    </div>
  );
};
