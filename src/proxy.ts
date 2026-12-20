import {
    convexAuthNextjsMiddleware,
    createRouteMatcher,
    nextjsMiddlewareRedirect
} from "@convex-dev/auth/nextjs/server";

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
});

export const config = {
    // The following matcher runs the proxy on all routes
    // except static assets  -
    matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
