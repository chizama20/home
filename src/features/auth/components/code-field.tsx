import type { Ref } from "react";

import { AUTH_CODE_LENGTH } from "../../../../convex/authCodes";
import { AuthField } from "./auth-field";

// Keeps only digits, so a pasted "1234 5678" or "Code: 12345678" still works.
const toCode = (value: string) => value.replace(/\D/g, "").slice(0, AUTH_CODE_LENGTH);

interface CodeFieldProps {
  id: string;
  value: string;
  onChange: (code: string) => void;
  error?: string | null;
  disabled?: boolean;
  // The "We sent a code to …" text, read when the field gets focus.
  describedBy?: string;
  autoFocus?: boolean;
  ref?: Ref<HTMLInputElement>;
}

// One input, not eight boxes: paste, SMS/email autofill
// (autocomplete="one-time-code") and screen readers all just work.
export const CodeField = ({ onChange, ...props }: CodeFieldProps) => (
  <AuthField
    {...props}
    label="Code"
    onChange={(e) => onChange(toCode(e.target.value))}
    onPaste={(e) => {
      e.preventDefault();
      onChange(toCode(e.clipboardData.getData("text")));
    }}
    type="text"
    inputMode="numeric"
    autoComplete="one-time-code"
    autoCapitalize="none"
    autoCorrect="off"
    spellCheck={false}
    pattern="[0-9]*"
    maxLength={AUTH_CODE_LENGTH}
    className="font-mono text-lg tracking-widest md:text-lg"
  />
);
