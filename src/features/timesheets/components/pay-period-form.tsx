"use client";

import { useId, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, InfoIcon } from "lucide-react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorField } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { describePeriodRule } from "../../../../convex/lib/payPeriods";
import {
  anchorProblem,
  goLiveTip,
  PERIOD_CHOICES,
  payPeriodArgs,
  payPeriodFormOf,
  payPeriodPreview,
  savedText,
  upcomingChangeText,
  workweekStartName,
  type PayPeriodForm as FormValues,
} from "../lib/pay-period-form";
import type { PayrollSettings, PeriodKind } from "../types";

export type SavePayPeriodResult = { effectiveFrom: string; transition: { start: string; end: string } | null };

interface PayPeriodFormProps {
  // undefined while loading.
  settings: PayrollSettings | undefined;
  // Already mapped to words.
  error: string | null;
  // Rejects with the server error, shown in the form.
  onSave: (args: { kind: PeriodKind; anchorDate?: string }) => Promise<SavePayPeriodResult>;
  toMessage: (err: unknown) => string;
}

// Settings → Payroll, the pay period (§11a): what it is now, and Change →
// the four choices with when the change takes effect and any transition
// period, worked out by the same plan the server runs. Every 2 weeks
// suggests its first date; another one is under More options. Before the
// first approval, a tip about starting the time clock on a workweek's
// first day.
export const PayPeriodForm = ({ settings, error, onSave, toMessage }: PayPeriodFormProps) => {
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  // Focus comes back to Change after Save or Cancel.
  const changeRef = useRef<HTMLButtonElement>(null);
  const backToChange = () => requestAnimationFrame(() => changeRef.current?.focus());

  if (error !== null) return <FormAlert>{error}</FormAlert>;
  if (settings === undefined) return <PayPeriodSkeleton />;

  const upcoming = settings.upcoming.period;

  return (
    <section aria-labelledby="pay-period-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-0.5">
          <h2 id="pay-period-heading" className="text-sm font-medium">
            Pay period
          </h2>
          <p className="text-sm">{describePeriodRule(settings.current.period)}</p>
          {upcoming !== undefined && (
            <p className="text-xs text-muted-foreground">
              {upcomingChangeText(upcoming)}
            </p>
          )}
        </div>
        {!editing && (
          <Button
            ref={changeRef}
            variant="outline"
            size="lg"
            className="h-11 md:h-8"
            onClick={() => {
              setSaved(null);
              setEditing(true);
            }}
          >
            Change
          </Button>
        )}
      </div>

      <div role="status">
        {saved !== null && !editing && (
          <p className="flex items-start gap-1.5 text-sm">
            <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            {saved}
          </p>
        )}
      </div>

      {editing && (
        <ChangeForm
          settings={settings}
          onSave={onSave}
          toMessage={toMessage}
          onDone={(text) => {
            setSaved(text);
            setEditing(false);
            backToChange();
          }}
          onCancel={() => {
            setEditing(false);
            backToChange();
          }}
        />
      )}

      {!settings.hasApprovals && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <InfoIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {goLiveTip(settings)}
        </p>
      )}
    </section>
  );
};

interface ChangeFormProps {
  settings: PayrollSettings;
  onSave: PayPeriodFormProps["onSave"];
  toMessage: (err: unknown) => string;
  onDone: (savedText: string) => void;
  onCancel: () => void;
}

const ChangeForm = ({ settings, onSave, toMessage, onDone, onCancel }: ChangeFormProps) => {
  const ids = useId();
  const [form, setForm] = useState<FormValues>(() => payPeriodFormOf(settings));
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server's word on the start date, shown under the field until it
  // changes.
  const [serverAnchorError, setServerAnchorError] = useState<string | null>(null);

  const anchorError = anchorProblem(form, settings) ?? serverAnchorError;
  // A date problem opens More options, so the field it's about shows.
  const showMore = more || anchorError !== null;
  const preview = payPeriodPreview(form, settings);
  const day = workweekStartName(settings);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (preview === null || !preview.changed) return;
    setError(null);
    setServerAnchorError(null);
    setBusy(true);
    const hadApprovals = settings.hasApprovals;
    onSave(payPeriodArgs(form, settings))
      .then((result) => onDone(savedText(result, hadApprovals)))
      .catch((err: unknown) => {
        setBusy(false);
        if (getErrorField(err) === "anchorDate") setServerAnchorError(toMessage(err));
        else setError(toMessage(err));
      });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-lg border border-border bg-card p-4">
      {error !== null && <FormAlert>{error}</FormAlert>}

      <fieldset className="space-y-2" disabled={busy}>
        <legend className="text-sm font-medium">How often do you pay?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PERIOD_CHOICES.map((choice) => (
            <label
              key={choice.kind}
              className="flex min-h-11 cursor-pointer items-start gap-2 rounded-md border border-border p-3 has-checked:border-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
            >
              <input
                type="radio"
                name={`${ids}-kind`}
                value={choice.kind}
                checked={form.kind === choice.kind}
                onChange={() => setForm((f) => ({ ...f, kind: choice.kind }))}
                className="mt-0.5 size-4 accent-primary"
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">{choice.label}</span>
                <span className="block text-xs text-muted-foreground">{choice.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {form.kind === "biweekly" && (
        <div className="space-y-2">
          <Button
            type="button"
            variant="ghost"
            size="lg"
            className="h-11 md:h-8"
            aria-expanded={showMore}
            aria-controls={showMore ? `${ids}-more` : undefined}
            onClick={() => setMore((m) => !m)}
          >
            More options
            <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", showMore && "rotate-180")} />
          </Button>
          {showMore && (
            <div id={`${ids}-more`} className="space-y-1.5">
              <label htmlFor={`${ids}-anchor`} className="text-sm font-medium">
                First period starts
              </label>
              <Input
                id={`${ids}-anchor`}
                type="date"
                value={form.anchorDate}
                disabled={busy}
                onChange={(e) => {
                  setServerAnchorError(null);
                  setForm((f) => ({ ...f, anchorDate: e.target.value }));
                }}
                aria-invalid={anchorError !== null}
                aria-describedby={`${ids}-anchor-hint`}
                className="h-11 w-full sm:w-48 md:h-8"
              />
              <p
                id={`${ids}-anchor-hint`}
                className={cn("text-xs", anchorError !== null ? "text-destructive" : "text-muted-foreground")}
              >
                {anchorError ?? `A ${day}, the first day of your workweek.`}
              </p>
            </div>
          )}
        </div>
      )}

      {preview !== null && (
        <p role="status" className="rounded-md bg-muted p-3 text-sm">
          {preview.text}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" size="lg" className="h-11 md:h-8" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="lg"
          className="h-11 md:h-8"
          disabled={busy || preview === null || !preview.changed}
        >
          {busy ? "Saving…" : "Save pay period"}
        </Button>
      </div>
    </form>
  );
};

const PayPeriodSkeleton = () => (
  <div aria-busy="true" className="space-y-2">
    <span role="status" className="sr-only">
      Loading pay period
    </span>
    <Skeleton className="h-4 w-24" />
    <Skeleton className="h-4 w-56 max-w-full" />
  </div>
);
