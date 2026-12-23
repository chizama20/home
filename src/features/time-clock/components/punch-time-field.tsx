"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PICK_OCCURRENCE, resolvePunchTime, type PunchTimeValue } from "../lib/punch-edit";

interface PunchTimeFieldProps {
  id: string;
  // "Clock-in", "Clock-out".
  label: string;
  value: PunchTimeValue;
  onChange: (value: PunchTimeValue) => void;
  // The punch's home zone: the date and time are read there.
  timeZone: string;
  error: string | null;
  disabled: boolean;
}

// Where to put focus for a field's error: the EDT/EST choice when that's
// what's missing, else the date.
export const punchTimeFocusId = (id: string, error: string | undefined | null) =>
  error === PICK_OCCURRENCE ? `${id}-occurrence-first` : `${id}-date`;

// A punch time (Step 8 §2.2): a date and a time in the home's zone. In the
// repeated fall-back hour it asks which one ("1:30 AM EDT (first)" /
// "1:30 AM EST (second)"), since an hour's pay depends on it. A time
// skipped by spring forward is caught when saving.
export const PunchTimeField = ({ id, label, value, onChange, timeZone, error, disabled }: PunchTimeFieldProps) => {
  const errorId = `${id}-error`;
  // A missing EDT/EST choice belongs to the radios, not the date and time.
  const pick = error === PICK_OCCURRENCE;
  const describedBy = error && !pick ? errorId : undefined;
  return (
    <fieldset className="min-w-0 space-y-1.5" disabled={disabled}>
      <legend className="text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-date`} className="sr-only">
            {label} date
          </label>
          <Input
            id={`${id}-date`}
            type="date"
            className="h-11"
            value={value.date}
            onChange={(e) => onChange({ date: e.target.value, time: value.time, occurrence: null })}
            required
            aria-invalid={error !== null && !pick}
            aria-describedby={describedBy}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-time`} className="sr-only">
            {label} time
          </label>
          <Input
            id={`${id}-time`}
            type="time"
            className="h-11"
            value={value.time}
            onChange={(e) => onChange({ date: value.date, time: e.target.value, occurrence: null })}
            required
            aria-invalid={error !== null && !pick}
            aria-describedby={describedBy}
          />
        </div>
      </div>
      <FoldChoice
        id={id}
        label={label}
        value={value}
        timeZone={timeZone}
        onChange={onChange}
        errorId={pick ? errorId : undefined}
      />
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
};

// The two occurrences of a repeated wall time, as radios; nothing for a
// time that happens once.
const FoldChoice = ({
  id,
  label,
  value,
  timeZone,
  onChange,
  errorId,
}: {
  id: string;
  label: string;
  value: PunchTimeValue;
  timeZone: string;
  onChange: (value: PunchTimeValue) => void;
  // Set while the choice is the field's error.
  errorId?: string;
}) => {
  const both = resolvePunchTime({ ...value, occurrence: null }, timeZone);
  if (both.kind !== "choose") return null;
  const options = [
    { occurrence: "first" as const, text: both.first.label },
    { occurrence: "second" as const, text: both.second.label },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={`Which ${label.toLowerCase()} time`}
      aria-invalid={errorId !== undefined}
      aria-describedby={errorId}
      className="space-y-1"
    >
      <p className="text-xs text-muted-foreground">The clocks went back that night, so this time happened twice.</p>
      <div className="grid grid-cols-1 gap-1 @xs:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.occurrence}
            className={cn(
              "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-sm md:min-h-9",
              "has-checked:border-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
            )}
          >
            <input
              id={`${id}-occurrence-${option.occurrence}`}
              type="radio"
              name={`${id}-occurrence`}
              className="size-4 shrink-0 accent-primary"
              checked={value.occurrence === option.occurrence}
              onChange={() => onChange({ ...value, occurrence: option.occurrence })}
            />
            <span className="tabular-nums">{option.text}</span>
          </label>
        ))}
      </div>
    </div>
  );
};
