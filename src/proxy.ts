import {
    convexAuthNextjsMiddleware,
    createRouteMatcher,
    nextjsMiddlewareRedirect
} from "@convex-dev/auth/nextjs/server";
import { NextResponse } from "next/server";

import { buildCsp } from "@/lib/csp";
import { safeRedirect, signInUrl } from "@/lib/safe-redirect";

const isPublicPage = createRouteMatcher(["/auth"])
// Invite links open signed out too (the page offers sign-in and sign-up).
// Kept apart from isPublicPage, which also sends signed-in people away:
// they must stay here to accept.
const isInvitePage = createRouteMatcher(["/invite/:token"])

export default convexAuthNextjsMiddleware(async (request, { convexAuth }) => {
    const isAuthenticated = await convexAuth.isAuthenticated();
    const { pathname, search, origin, searchParams } = request.nextUrl;

    // Signed out: sign in, then come back to the page that was asked for.
    if (!isPublicPage(request) && !isInvitePage(request) && !isAuthenticated) {
        return nextjsMiddlewareRedirect(request, signInUrl(`${pathname}${search}`))
    }

    // Already signed in: skip the sign-in page, keeping a deep link.
    if (isPublicPage(request) && isAuthenticated) {
        return nextjsMiddlewareRedirect(
            request,
            safeRedirect(searchParams.get("redirectTo"), origin)
        )
    }

    // Strict CSP (src/lib/csp.ts). Next reads the nonce from the request's
    // CSP header while rendering; the layout reads x-nonce for next-themes.
    // Built here, after the wrapper has written refreshed auth cookies onto
    // the request, so the page renders with them.
    const nonce = btoa(crypto.randomUUID());
    const csp = buildCsp({
        nonce,
        isDev: process.env.NODE_ENV === "development",
        convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
        convexSiteUrl: process.env.NEXT_PUBLIC_CONVEX_SITE_URL,
    });
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("Content-Security-Policy", csp);

    const response = NextResponse.next({ request: { headers } });
    response.headers.set("Content-Security-Policy", csp);
    // A nonce is per response; never let a cache replay it.
    response.headers.set("Cache-Control", "no-store");
    return response;
});

export const config = {
    // The following matcher runs the proxy on all routes
    // except static assets  -
    matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
