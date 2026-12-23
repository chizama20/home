"use client";

import type { Ref } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { NOTE_CHIPS, PUNCH_NOTE_MAX } from "../../../../convex/lib/punchRules";

interface PunchNoteFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  disabled: boolean;
  textareaRef?: Ref<HTMLTextAreaElement>;
  // Quick picks; the punch ones unless given (Reopen has its own).
  chips?: readonly string[];
}

// The admin's required note on a punch change: quick-pick chips over a
// field that starts empty (one tap fills it), with the hint "Why? Don't
// include resident information." (§11a).
export const PunchNoteField = ({
  id,
  value,
  onChange,
  error,
  disabled,
  textareaRef,
  chips = NOTE_CHIPS,
}: PunchNoteFieldProps) => {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        Note
      </label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick notes">
        {chips.map((chip) => (
          <Button
            key={chip}
            type="button"
            variant="outline"
            className="h-11 rounded-md md:h-7"
            aria-pressed={value === chip}
            disabled={disabled}
            onClick={() => onChange(chip)}
          >
            {chip}
          </Button>
        ))}
      </div>
      <Textarea
        ref={textareaRef}
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        maxLength={PUNCH_NOTE_MAX}
        rows={2}
        required
        aria-invalid={error !== null}
        aria-describedby={error ? `${errorId} ${hintId}` : hintId}
      />
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
      <p id={hintId} className="text-xs text-muted-foreground">
        Why? Don&apos;t include resident information.
      </p>
    </div>
  );
};
