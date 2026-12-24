// Invite link tokens (research §3.1-§3.2). The raw token exists only in the
// invite email; the database keeps its hex SHA-256 (invites.tokenHash).

import { INVITE_TOKEN_PATTERN } from "./inviteRules";

// Matches INVITE_TOKEN_PATTERN once base64url-encoded.
const TOKEN_BYTES = 32;

// A new 256-bit token. Call it in a mutation: crypto.getRandomValues there
// is a per-execution ChaCha12 CSPRNG seeded by the server (research §3.1),
// the same source Convex Auth uses for its one-time codes. base64url has no
// ".", so the proxy matcher always runs on /invite/<token> (domain model
// §7.13).
export function generateInviteToken(): string {
  const bytes = new Uint8Array(TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Hex SHA-256 of a well-formed token, or null for anything that can't be a
// token (callers treat it exactly like an unknown token). A fast hash is
// enough: the input is 256 random bits, not a guessable password.
export async function inviteTokenHash(token: string): Promise<string | null> {
  if (!INVITE_TOKEN_PATTERN.test(token)) return null;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
