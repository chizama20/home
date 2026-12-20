import { isValidEmail, normalizeEmail } from "../../../../convex/lib/emailAddress";

// True when a typed email can't be the address behind a masked invite email
// ("n••@example.com", convex/lib/emailAddress.ts maskEmail): a different
// first character or domain. Compares only what the mask already shows, so
// the warning reveals nothing new. False until the email is complete.
export function mismatchesMaskedEmail(typed: string, masked: string): boolean {
  const email = normalizeEmail(typed);
  const maskAt = masked.lastIndexOf("@");
  if (!isValidEmail(email) || maskAt <= 0) return false;
  const domain = email.slice(email.lastIndexOf("@"));
  return email[0] !== masked[0] || domain !== masked.slice(maskAt);
}
