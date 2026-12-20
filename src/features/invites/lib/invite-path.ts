// The /invite/<token> page's path, shared by the invite page (its sign-in
// links) and the sign-up form (which recognizes it in ?redirectTo=).

import { INVITE_TOKEN_PATTERN } from "../../../../convex/lib/inviteRules";

const INVITE_PREFIX = "/invite/";

export const invitePath = (token: string) => `${INVITE_PREFIX}${token}`;

// The token in a path like "/invite/<token>", or null for any other path.
export function inviteTokenFromPath(path: string | undefined): string | null {
  if (path === undefined || !path.startsWith(INVITE_PREFIX)) return null;
  const token = path.slice(INVITE_PREFIX.length);
  return INVITE_TOKEN_PATTERN.test(token) ? token : null;
}
