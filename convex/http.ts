import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { auth } from "./auth";
import { magicBytesMatch } from "./lib/residentDocumentRules";

const http = httpRouter();

auth.addHttpRoutes(http);

// Resident files (Step 10b, docs/step-10-phase0-domain-model.md §5.3). The
// only way a resident file leaves Convex: never ctx.storage.getUrl, whose
// URL anyone holding it could read forever. The caller sends
// `Authorization: Bearer <Convex Auth JWT>`; ids travel in the body, never
// the path.
const RESIDENT_FILES = "/resident-files";

// The web app's origin from SITE_URL (dev's is http://localhost:3000, so
// localhost works on dev and never on prod), or null when unset or not a
// URL. Compared as an origin, so a trailing slash or path doesn't matter.
function appOrigin(): string | null {
  try {
    return env.SITE_URL ? new URL(env.SITE_URL).origin : null;
  } catch {
    return null;
  }
}

// A browser request from anywhere but the app. No Origin (curl, server
// code) isn't a browser cross-origin request, so it isn't refused here.
function foreignOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin !== null && origin !== appOrigin();
}

// CORS for the web app only.
function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin");
  const allowed = origin !== null && origin === appOrigin();
  return {
    Vary: "Origin",
    ...(allowed
      ? {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Expose-Headers": "Content-Disposition",
          "Access-Control-Max-Age": "600",
        }
      : {}),
  };
}

// No detail in any refusal (§5.3 step 5).
function status(request: Request, code: number): Response {
  return new Response(null, { status: code, headers: { ...corsHeaders(request), "Cache-Control": "no-store" } });
}

type FileRequest = { orgId: string; documentId: string; disposition: "inline" | "attachment" };

function parseBody(body: unknown): FileRequest | null {
  if (typeof body !== "object" || body === null) return null;
  const { orgId, documentId, disposition } = body as Record<string, unknown>;
  if (typeof orgId !== "string" || typeof documentId !== "string") return null;
  if (disposition !== "inline" && disposition !== "attachment") return null;
  return { orgId, documentId, disposition };
}

http.route({
  path: RESIDENT_FILES,
  method: "OPTIONS",
  handler: httpAction(async (_ctx, request) => {
    const headers = corsHeaders(request);
    return new Response(null, { status: "Access-Control-Allow-Origin" in headers ? 204 : 403, headers });
  }),
});

http.route({
  path: RESIDENT_FILES,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    // Refused before anything is read, logged or sent.
    if (foreignOrigin(request)) return status(request, 403);
    try {
      let body: FileRequest | null;
      try {
        body = parseBody(await request.json());
      } catch {
        body = null;
      }
      if (body === null) return status(request, 400);
      // An expired or invalid token can throw here rather than return null;
      // either way the client refreshes and retries once.
      const identity = await ctx.auth.getUserIdentity().catch(() => null);
      if (identity === null) return status(request, 401);

      const grant = await ctx.runMutation(internal.residentFiles.authorize, body);
      if (!grant.ok) return status(request, grant.status);

      const blob = await ctx.storage.get(grant.storageId);
      if (blob === null) return status(request, 404);
      const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      if (!magicBytesMatch(grant.contentType, head)) {
        // A damaged or disguised file. Ids only, never content (§10).
        console.warn("resident file bytes don't match their type", { documentId: body.documentId });
        return status(request, 415);
      }
      return new Response(blob, {
        status: 200,
        headers: {
          ...corsHeaders(request),
          "Content-Type": grant.contentType,
          "Content-Disposition": `${body.disposition}; filename="${grant.filename}"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Referrer-Policy": "no-referrer",
        },
      });
    } catch {
      return status(request, 500);
    }
  }),
});

export default http;
