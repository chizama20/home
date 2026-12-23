"use client";

import { ChevronDownIcon, CopyIcon, PlusIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { tabsListVariants } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  MAX_RANGES_PER_DAY,
  weekdayName,
} from "../../../../convex/lib/availabilityRules";
import {
  clockLabel,
  DEFAULT_HOURS,
  daySummary,
  endHint,
  endOptionLabel,
  nextHours,
  timeOptions,
  WEEKDAYS,
  type DayForm,
  type DayMode,
  type HoursRow,
} from "../lib/availability-form";

const MODES: readonly { mode: DayMode; label: string }[] = [
  { mode: "allDay", label: "All day" },
  { mode: "hours", label: "Set hours" },
  { mode: "notFree", label: "Not free" },
];

// Where "Copy to other days" can send a day's choice.
const COPY_TARGETS = [
  { label: "Weekdays (Mon–Fri)", days: WEEKDAYS, spoken: "Monday to Friday" },
  { label: "Every day", days: [0, 1, 2, 3, 4, 5, 6], spoken: "every day" },
] as const;

interface DayRowProps {
  idPrefix: string;
  weekday: number;
  day: DayForm;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onChange: (day: DayForm) => void;
  // Copies this day onto `to`; `spoken` names them for the announcement.
  onCopy: (to: readonly number[], spoken: string) => void;
  error: string | null;
  disabled: boolean;
}

// One weekday of the availability form. Collapsed it reads like a
// sentence ("Monday · 7:00 AM – 3:00 PM"); tapping it opens the choice:
// All day, Set hours (From–To pairs in half hours, overnight allowed, up to
// three), or Not free, plus "Copy to other days".
export const DayRow = ({
  idPrefix,
  weekday,
  day,
  expanded,
  onExpandedChange,
  onChange,
  onCopy,
  error,
  disabled,
}: DayRowProps) => {
  const name = weekdayName(weekday);
  const id = `${idPrefix}-${weekday}`;
  const errorId = `${id}-error`;
  const summary = daySummary(weekday, day);

  const setMode = (mode: DayMode) =>
    onChange({ mode, hours: day.hours.length > 0 ? day.hours : [DEFAULT_HOURS] });
  const setRow = (index: number, row: HoursRow) =>
    onChange({ ...day, hours: day.hours.map((r, i) => (i === index ? row : r)) });
  const removeRow = (index: number) =>
    onChange({ ...day, hours: day.hours.filter((_, i) => i !== index) });
  const addRow = () => onChange({ ...day, hours: [...day.hours, nextHours(day.hours)] });

  return (
    <li>
      <h3>
        <button
          type="button"
          id={`${id}-toggle`}
          aria-expanded={expanded}
          aria-controls={expanded ? `${id}-panel` : undefined}
          aria-describedby={error ? errorId : undefined}
          onClick={() => onExpandedChange(!expanded)}
          className="flex min-h-11 w-full items-start gap-3 px-4 py-3 text-left text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span className="w-24 shrink-0 font-medium sm:w-28">{name}</span>
          <span
            className={cn(
              "min-w-0 flex-1 break-words tabular-nums",
              day.mode === "notFree" && "text-muted-foreground",
            )}
          >
            {summary}
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform",
              expanded && "rotate-180",
            )}
          />
        </button>
      </h3>

      {error && !expanded && (
        <p id={errorId} className="px-4 pb-3 text-xs text-destructive">
          {error}
        </p>
      )}

      {expanded && (
        <div id={`${id}-panel`} className="space-y-3 border-t border-border px-4 py-3">
          <fieldset disabled={disabled}>
            <legend className="sr-only">{name}</legend>
            <div className={cn(tabsListVariants(), "grid h-11 w-full grid-cols-3 sm:w-fit md:h-8")}>
              {MODES.map(({ mode, label }) => (
                <label
                  key={mode}
                  className="flex h-full cursor-pointer items-center justify-center rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap text-foreground/60 transition-colors hover:text-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-50 dark:text-muted-foreground dark:has-checked:border-input dark:has-checked:bg-input/30 dark:has-checked:text-foreground"
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name={`${id}-mode`}
                    value={mode}
                    checked={day.mode === mode}
                    onChange={() => setMode(mode)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          {day.mode === "hours" && (
            <ul className="space-y-3">
              {day.hours.map((row, index) => (
                <HoursRowFields
                  key={index}
                  id={`${id}-${index}`}
                  weekday={weekday}
                  // "Monday", then "Monday, hours 2".
                  spokenName={index === 0 ? name : `${name}, hours ${index + 1}`}
                  row={row}
                  onChange={(next) => setRow(index, next)}
                  onRemove={day.hours.length > 1 ? () => removeRow(index) : null}
                  errorId={error ? errorId : null}
                  disabled={disabled}
                />
              ))}
            </ul>
          )}

          {error && (
            <p id={errorId} className="text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {day.mode === "hours" && day.hours.length < MAX_RANGES_PER_DAY && (
              <Button
                type="button"
                variant="ghost"
                className="-ml-2 h-11 text-primary md:h-8"
                onClick={addRow}
                disabled={disabled}
              >
                <PlusIcon aria-hidden="true" />
                Add hours
                <span className="sr-only"> on {name}</span>
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={disabled}
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    className={cn("h-11 text-primary md:h-8", day.mode !== "hours" && "-ml-2")}
                  />
                }
              >
                <CopyIcon aria-hidden="true" />
                Copy to other days
                <span className="sr-only"> ({name}: {summary})</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                {COPY_TARGETS.map((target) => (
                  <DropdownMenuItem
                    key={target.label}
                    className="min-h-11 md:min-h-8"
                    onClick={() => onCopy(target.days, target.spoken)}
                  >
                    {target.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}
    </li>
  );
};

interface HoursRowFieldsProps {
  id: string;
  weekday: number;
  spokenName: string;
  row: HoursRow;
  onChange: (row: HoursRow) => void;
  // Null for the only set of hours: "Not free" clears a day instead.
  onRemove: (() => void) | null;
  errorId: string | null;
  disabled: boolean;
}

// One From–To pair. The To list marks times at or before the start as the
// next day, and an overnight pair says where it ends.
const HoursRowFields = ({
  id,
  weekday,
  spokenName,
  row,
  onChange,
  onRemove,
  errorId,
  disabled,
}: HoursRowFieldsProps) => {
  const options = timeOptions([row.start, row.end]);
  const hint = endHint(weekday, row);
  const hintId = `${id}-hint`;
  const describedBy = [errorId, hint && hintId].filter(Boolean).join(" ") || undefined;

  return (
    <li className="space-y-1">
      <div className="flex items-end gap-2">
        {/* From and To sit side by side once there's 16rem for them (each
            select then shows "11:30 PM" unclipped). Narrower than that (a
            320px phone, or the Team dialog on a small phone) they stack. */}
        <div className="@container min-w-0 flex-1">
          <div className="grid grid-cols-1 gap-2 @3xs:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={`${id}-start`} className="text-xs font-medium text-muted-foreground">
                <span className="sr-only">{spokenName} </span>From
              </label>
              <NativeSelect
                id={`${id}-start`}
                size="lg"
                className="w-full"
                value={row.start}
                onChange={(e) => onChange({ ...row, start: Number(e.target.value) })}
                disabled={disabled}
                aria-invalid={errorId !== null}
                aria-describedby={describedBy}
              >
                {options.map((option) => (
                  <NativeSelectOption key={option.value} value={option.value}>
                    {option.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="min-w-0 space-y-1.5">
              <label htmlFor={`${id}-end`} className="text-xs font-medium text-muted-foreground">
                <span className="sr-only">{spokenName} </span>To
              </label>
              <NativeSelect
                id={`${id}-end`}
                size="lg"
                className="w-full"
                value={row.end}
                onChange={(e) => onChange({ ...row, end: Number(e.target.value) })}
                disabled={disabled}
                aria-invalid={errorId !== null}
                aria-describedby={describedBy}
              >
                {options.map((option) => (
                  <NativeSelectOption key={option.value} value={option.value}>
                    {endOptionLabel(option, row.start)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>
        </div>
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 text-muted-foreground"
            onClick={onRemove}
            disabled={disabled}
          >
            <XIcon aria-hidden="true" />
            <span className="sr-only">
              Remove {spokenName} {clockLabel(row.start)} to {clockLabel(row.end)}
            </span>
          </Button>
        )}
      </div>
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground tabular-nums">
          {hint}
        </p>
      )}
    </li>
  );
};
