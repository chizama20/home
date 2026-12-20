// Validates a post-sign-in destination taken from the URL (`?redirectTo=`),
// so it can never send someone to another site (open redirect). Used by the
// proxy, the password and Google sign-in paths, and the org provider.
// PLAN.md §12 Step 5, docs/step-5-phase0-research.md §5.2.

export const DEFAULT_REDIRECT = "/";

// The sign-in page itself is never a destination: it would only bounce
// back to "/" and drop the link.
const AUTH_PATH = "/auth";

export function safeRedirect(value: unknown, origin: string): string {
  if (typeof value !== "string") return DEFAULT_REDIRECT;
  // A local path only: one leading "/", never "//" or "/\" (protocol-
  // relative), and no backslashes anywhere (browsers read them as "/").
  if (!value.startsWith("/") || value.startsWith("//")) return DEFAULT_REDIRECT;
  if (value.includes("\\")) return DEFAULT_REDIRECT;

  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return DEFAULT_REDIRECT;
  }
  // The URL parser drops tabs and newlines, so "/\t/evil.com" only shows
  // itself as cross-origin here.
  if (url.origin !== new URL(origin).origin) return DEFAULT_REDIRECT;
  if (url.pathname === AUTH_PATH || url.pathname.startsWith(`${AUTH_PATH}/`)) {
    return DEFAULT_REDIRECT;
  }
  // Check the result, not the input: dot segments can collapse to "//host",
  // e.g. "/.//evil.com" -> "//evil.com", which the router treats as external.
  const path = `${url.pathname}${url.search}${url.hash}`;
  if (url.pathname.startsWith("//") || new URL(path, origin).origin !== url.origin) {
    return DEFAULT_REDIRECT;
  }
  return path;
}

// The /auth search param that picks the first form; see signInUrl.
export const AUTH_VIEW_PARAM = "view";

// The sign-in URL that returns to `path` afterwards. "/" needs no param.
// `signUp` opens the create-account form instead of sign-in (?view=signUp).
export function signInUrl(path: string, options?: { signUp?: boolean }): string {
  const params = [
    ...(options?.signUp ? [`${AUTH_VIEW_PARAM}=signUp`] : []),
    ...(path === DEFAULT_REDIRECT ? [] : [`redirectTo=${encodeURIComponent(path)}`]),
  ];
  return params.length === 0 ? AUTH_PATH : `${AUTH_PATH}?${params.join("&")}`;
}
