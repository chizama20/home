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
