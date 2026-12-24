import type { ReactNode } from "react";

// The one field layout for forms: label, input, hint, error. Inputs point
// at the hint and error with {...fieldAria(id, error, hasHint)}.
interface FieldProps {
  id: string;
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export const Field = ({ id, label, optional, hint, error, children }: FieldProps) => (
  <div className="min-w-0 space-y-1.5">
    <label htmlFor={id} className="text-sm font-medium">
      {label}
      {optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
    </label>
    {children}
    {hint && (
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
    )}
    {error && (
      <p id={`${id}-error`} className="text-xs text-destructive">
        {error}
      </p>
    )}
  </div>
);

// The aria props an input inside <Field> needs.
export const fieldAria = (id: string, error: string | undefined, hint?: boolean) => ({
  "aria-invalid": error ? true : undefined,
  "aria-describedby":
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
});
