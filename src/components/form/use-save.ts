"use client";

import { useState } from "react";

import { getErrorField, getErrorMessage } from "@/lib/errors";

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
  // The field a failed save named, so the form can focus it once inputs
  // re-enable.
  const errorField = error?.field ?? null;
  return { pending, run, fieldError, formError, errorField, clear: () => setError(null) };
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
