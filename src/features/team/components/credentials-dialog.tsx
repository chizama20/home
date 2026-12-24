"use client";

import { useRef, useState, type ComponentProps, type RefObject } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getErrorField, getErrorMessage } from "@/lib/errors";
import { CREDENTIALS_MAX } from "../../../../convex/lib/members";
import { ADMIN_TITLE, STAFF_TITLE } from "../../../../convex/lib/signatures";
import type { Member } from "../api/use-members";
import { useSetCredentials } from "../api/use-set-credentials";
import { memberName } from "../lib/member-copy";

// Common titles in AFC homes, one tap each; anything else can be typed.
const SUGGESTIONS = ["DCW", "CNA", "LPN", "RN", "QIDP"] as const;

interface CredentialsDialogProps {
  member: Member;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called with the title they now sign as, just before the dialog closes
  // after a save that changed something.
  onSaved: (signerTitle: string) => void;
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
}

// A member's credentials: their title on signed notes and reports. Blank
// means their role's title (DCW, or Administrator for admins), shown as the
// placeholder. Saving what's already set writes nothing, so the fallback is
// never pinned. Focus starts in the field; it can't be dismissed while
// saving, and keeps the input on failure.
export const CredentialsDialog = ({ member, open, onOpenChange, onSaved, finalFocus }: CredentialsDialogProps) => {
  const { setCredentials, isPending } = useSetCredentials();
  const inputRef = useRef<HTMLInputElement>(null);
  // What blank means: the role's title (equal to signerTitle while unset).
  const fallback = member.role === "admin" ? ADMIN_TITLE : STAFF_TITLE;

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" initialFocus={inputRef} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle className="break-words">
            {member.isSelf ? "Your credentials" : `Credentials for ${memberName(member)}`}
          </DialogTitle>
          <DialogDescription>Their title when they sign a daily note or incident report.</DialogDescription>
        </DialogHeader>
        <CredentialsForm
          initial={member.credentials ?? ""}
          fallback={fallback}
          isSelf={member.isSelf}
          isPending={isPending}
          inputRef={inputRef}
          onSubmit={async (value) => {
            if (value !== (member.credentials ?? "")) {
              await setCredentials(member._id, value === "" ? null : value);
              onSaved(value === "" ? fallback : value);
            }
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

interface CredentialsFormProps {
  initial: string;
  fallback: string;
  isSelf: boolean;
  isPending: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  // Rejects with the server error, shown in place.
  onSubmit: (value: string) => Promise<unknown>;
}

const CredentialsForm = ({ initial, fallback, isSelf, isPending, inputRef, onSubmit }: CredentialsFormProps) => {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<{ field: boolean; message: string } | null>(null);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    onSubmit(value.trim()).catch((err: unknown) => {
      setError({
        field: getErrorField(err) === "credentials",
        message: getErrorMessage(err, "Could not save the credentials. Try again."),
      });
      requestAnimationFrame(() => inputRef.current?.focus());
    });
  };

  const fieldError = error?.field ? error.message : null;

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      {error !== null && !error.field && <FormAlert>{error.message}</FormAlert>}
      <div className="space-y-1.5">
        <label htmlFor="member-credentials" className="text-sm font-medium">
          Credentials
        </label>
        <Input
          ref={inputRef}
          id="member-credentials"
          className="h-11"
          value={value}
          maxLength={CREDENTIALS_MAX}
          placeholder={fallback}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          disabled={isPending}
          autoComplete="off"
          aria-invalid={fieldError !== null}
          aria-describedby={fieldError ? "member-credentials-error member-credentials-hint" : "member-credentials-hint"}
        />
        {fieldError && (
          <p id="member-credentials-error" className="text-xs text-destructive">
            {fieldError}
          </p>
        )}
        <p id="member-credentials-hint" className="text-xs text-muted-foreground">
          Pick one below or type another. Left blank, {isSelf ? "you sign" : "they sign"} as {fallback}.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Common credentials">
        {SUGGESTIONS.map((s) => (
          <Button
            key={s}
            type="button"
            variant={value.trim() === s ? "secondary" : "outline"}
            size="sm"
            className="h-11 min-w-14 md:h-8"
            aria-pressed={value.trim() === s}
            disabled={isPending}
            onClick={() => {
              setValue(s);
              setError(null);
            }}
          >
            {s}
          </Button>
        ))}
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" className="h-11" />} disabled={isPending}>
          Cancel
        </DialogClose>
        <Button type="submit" size="lg" className="h-11" disabled={isPending}>
          {isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
};
