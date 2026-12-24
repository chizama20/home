// Checks on a new password (sign-up and reset) on top of the composition
// rules in convex/passwordRequirements.ts. Called from the Password wrapper
// in convex/auth.ts. Nothing here logs or sends the password, its hash
// beyond the 5-character range prefix, or the email.

// Have I Been Pwned's k-anonymity range API: only the first 5 hex
// characters of the SHA-1 leave the server, and Add-Padding makes every
// response a similar size so the prefix can't be guessed from its length
// (https://haveibeenpwned.com/API/v3#PwnedPasswords).
const RANGE_URL = "https://api.pwnedpasswords.com/range/";
const TIMEOUT_MS = 2000;

// The shortest email local part that counts: shorter ones ("al", "jo")
// turn up inside unrelated words.
export const MIN_LOCAL_PART = 4;

async function sha1Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

// True when the password appears in a known breach, false when it doesn't,
// null when the check couldn't run (timeout, network, bad response). The
// caller fails open on null; the warning carries only the reason.
export async function isBreachedPassword(password: string): Promise<boolean | null> {
  const hash = await sha1Hex(password);
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${RANGE_URL}${prefix}`, {
      headers: { "Add-Padding": "true" },
      signal: controller.signal,
    });
    if (!response.ok) {
      console.warn(`Breached-password check skipped: HTTP ${response.status}`);
      return null;
    }
    const body = await response.text();
    for (const line of body.split("\n")) {
      const [lineSuffix, count] = line.trim().split(":");
      // Padding rows have a count of 0.
      if (lineSuffix === suffix && Number(count) > 0) return true;
    }
    return false;
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown";
    console.warn(`Breached-password check skipped: ${reason}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// True when the password contains the email's local part (the bit before
// "@", case-insensitive), if that part is at least MIN_LOCAL_PART long.
export function containsEmailLocalPart(password: string, email: string): boolean {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  return local.length >= MIN_LOCAL_PART && password.toLowerCase().includes(local);
}
