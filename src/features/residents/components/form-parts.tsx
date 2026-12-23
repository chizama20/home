"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getErrorField, getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

// The one field layout for resident forms: label, input, hint, error.
// Inputs point at the hint and error with aria-describedby={describedBy(…)}.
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

// "More options": the rarer fields, closed by default (simple first).
// Controlled, so a server error on a hidden field can open it.
interface MoreOptionsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // "More options" unless the section has a better name ("More details").
  label?: string;
  children: ReactNode;
}

export const MoreOptions = ({ open, onOpenChange, label = "More options", children }: MoreOptionsProps) => {
  const id = useId();
  return (
    <div>
      <Button
        type="button"
        variant="ghost"
        className="-ml-2 h-11 text-primary md:h-8"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpenChange(!open)}
      >
        {label}
        <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
      </Button>
      {open && (
        <div id={id} className="mt-2 space-y-4">
          {children}
        </div>
      )}
    </div>
  );
};

// A checkbox with its label and a one-line explanation, 44 px tall.
interface CheckboxFieldProps {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export const CheckboxField = ({ id, label, hint, checked, onChange, disabled }: CheckboxFieldProps) => (
  <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-sm">
    <input
      id={id}
      type="checkbox"
      className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      disabled={disabled}
    />
    <span className="space-y-0.5">
      <span className="block font-medium">{label}</span>
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </span>
  </label>
);

// One form's save: pending while it runs, and the error from a failed save
// (by field, or for the whole form). The caller keeps the input.
export function useSave<K extends string>(
  fields: readonly K[],
  fallback: string,
  aliases?: Partial<Record<string, K>>,
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ReturnType<typeof submitError<K>> | null>(null);

  // `onError` sees the raw error first; returning true means it was
  // handled there (e.g. the duplicate-resident choice).
  const run = (save: () => Promise<unknown>, onDone: () => void, onError?: (err: unknown) => boolean) => {
    setPending(true);
    setError(null);
    save()
      .then(onDone)
      .catch((err: unknown) => {
        if (onError?.(err)) return;
        throw err;
      })
      .catch((err: unknown) => setError(submitError(err, fields, fallback, aliases)))
      .finally(() => setPending(false));
  };

  const fieldError = (key: K) => (error?.field === key ? error.message : undefined);
  const formError = error?.field === null ? error.message : null;
  return { pending, run, fieldError, formError, clear: () => setError(null) };
}

// A failed save: the message goes next to its field when the server named
// one of this form's fields, otherwise above the buttons. The person's
// input is kept either way.
// `aliases` maps a server field name to this form's (contactName → name).
export function submitError<K extends string>(
  err: unknown,
  fields: readonly K[],
  fallback: string,
  aliases: Partial<Record<string, K>> = {},
): { field: K; message: string } | { field: null; message: string } {
  const message = getErrorMessage(err, fallback);
  const raw = getErrorField(err) as string | null;
  const field = raw === null ? null : (aliases[raw] ?? raw);
  const match = fields.find((key) => key === field);
  return match === undefined ? { field: null, message } : { field: match, message };
}
