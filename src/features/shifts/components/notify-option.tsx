"use client";

import { cn } from "@/lib/utils";
import { notifyCopy, type ChangeNotice } from "../lib/notify-window";

interface NotifyOptionProps {
  id: string;
  notice: ChangeNotice;
  // "Jo Park" for a member id.
  nameOf: (memberId: string) => string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled: boolean;
}

// Above Save / Delete when the change reaches someone on a published shift
// (changeNotice decides), naming them: a checkbox, on by default, when an
// email would go out (that version starts within 7 days), and a quiet line
// for anyone who'll only see it in the app. Nothing when nobody is told
// (drafts, open shifts, ended shifts, note-only edits).
export const NotifyOption = ({
  id,
  notice,
  nameOf,
  checked,
  onCheckedChange,
  disabled,
}: NotifyOptionProps) => {
  if (notice.kind === "none") return null;
  const { checkbox, appLine } = notifyCopy(notice, nameOf);
  return (
    <div>
      {checkbox !== null && (
        <label
          htmlFor={id}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-2.5 text-sm break-words",
            appLine === null ? "-my-2" : "-mt-2",
          )}
        >
          <input
            id={id}
            type="checkbox"
            className="size-4 shrink-0 cursor-pointer accent-primary"
            checked={checked}
            onChange={(e) => onCheckedChange(e.target.checked)}
            disabled={disabled}
          />
          {checkbox}
        </label>
      )}
      {appLine !== null && <p className="text-xs break-words text-muted-foreground">{appLine}</p>}
    </div>
  );
};
