// Email address rules shared by auth (convex/auth.ts) and, from Step 5.1,
// invites. Every stored or compared email goes through normalizeEmail first
// (PLAN.md §11, Dec 20: emails are lowercase from now on).

export const EMAIL_MAX = 254;

// Trims and lowercases. Non-strings become "", which isValidEmail rejects.
export function normalizeEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

// A deliberately loose shape check on a normalized email: one "@", a
// non-empty local part, a dotted domain, no whitespace. Deliverability is
// proven by the verification code, not by this.
export function isValidEmail(email: string): boolean {
  return (
    email.length > 0 &&
    email.length <= EMAIL_MAX &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

// "n••@example.com" for "nina@example.com": the first character of the local
// part and the whole domain. Shown on the invite page to whoever holds the
// link, so the full address is never revealed to a different account.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "••";
  return `${email[0]}••${email.slice(at)}`;
}
