// Platform review rules, shared by convex/platform.ts (server) and the
// /admin/orgs screen (client) so both enforce the same thing. Keep this
// module free of server imports so it can be bundled into the Next.js app.

export const REVIEW_NOTE_MAX = 500;

// Most orgs platform.listOrgs returns in one call.
export const PLATFORM_ORGS_CAP = 100;

// Error message for an invalid review note, or null when valid. Trims before
// checking; callers store the trimmed note.
export function validateReviewNote(note: string): string | null {
  const trimmed = note.trim();
  if (trimmed.length === 0) {
    return "A note is required";
  }
  if (trimmed.length > REVIEW_NOTE_MAX) {
    return `Note must be at most ${REVIEW_NOTE_MAX} characters`;
  }
  return null;
}
