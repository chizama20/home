import { defineApp } from "convex/server";
import { v } from "convex/values";
import rateLimiter from "@convex-dev/rate-limiter/convex.config";
import resend from "@convex-dev/resend/convex.config";

// Typed env vars, read through `env` from ./_generated/server. All optional:
// convex/lib/email.ts decides what a missing value means.
const app = defineApp({
  env: {
    // Resend API key (secret). Missing → sends throw, unless dev code
    // logging is on (then the send is skipped and the code is only logged).
    RESEND_API_KEY: v.optional(v.string()),
    // Resend test mode: unset or "true" -> on, "false" -> off. Any other
    // value is rejected (lib/email.ts re-checks at send time).
    RESEND_TEST_MODE: v.optional(v.union(v.literal("true"), v.literal("false"))),
    // Sender, e.g. "Home <no-reply@mail.example.com>". Defaults to Resend's
    // shared test sender, which only works in test mode.
    EMAIL_FROM: v.optional(v.string()),
    // Dev-only: set to this deployment's name (e.g. "unique-bandicoot-232")
    // to log auth codes and invite links to the Convex logs. See
    // devEmailLoggingEnabled.
    DEV_LOG_AUTH_LINKS: v.optional(v.string()),
    // The web app's origin, e.g. "http://localhost:3000". Invite links are
    // `${SITE_URL}/invite/<token>`; Convex Auth reads it for redirects too.
    // Missing → invite sends throw.
    SITE_URL: v.optional(v.string()),
  },
});

app.use(resend);
app.use(rateLimiter);

export default app;
