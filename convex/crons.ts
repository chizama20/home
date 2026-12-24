import { cronJobs } from "convex/server";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
// Raw builder: a system job with no caller, so no org wrapper applies.
// eslint-disable-next-line no-restricted-imports
import { internalMutation } from "./_generated/server";

// The Resend component stores every email body (with its code, and invite
// links from 5.1) until cleaned up (research §4.1). One hour outlives the
// component's retries (5 attempts from a 30 s backoff, about 16 minutes)
// and the 15-minute code lifetime, so nothing still useful is deleted.
// It assumes nothing reads the component's status() or stores its emailId:
// after an hour the row is gone. Step 5.1 must not show invite delivery
// status from the component; track it in our own tables if it's needed.
const EMAIL_RETENTION_MS = 60 * 60 * 1000;

export const cleanupResendEmails = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    // Delivered/bounced/cancelled emails (finalized by webhook events).
    await ctx.scheduler.runAfter(0, components.resend.lib.cleanupOldEmails, {
      olderThan: EMAIL_RETENTION_MS,
    });
    // Everything else past retention. Without webhooks, sent emails are
    // never finalized, so this is the job that actually removes them.
    await ctx.scheduler.runAfter(
      0,
      components.resend.lib.cleanupAbandonedEmails,
      { olderThan: EMAIL_RETENTION_MS },
    );
    return null;
  },
});

const crons = cronJobs();

crons.interval(
  "clean up stored Resend email bodies",
  { hours: 1 },
  internal.crons.cleanupResendEmails,
  {},
);

// Abandoned or refused resident uploads (Step 10b, §11.15). Any future
// feature that stores files must be added to the check in
// convex/residentFiles.ts, or its files get deleted.
crons.interval(
  "delete orphaned resident uploads",
  { hours: 24 },
  internal.residentFiles.cleanupOrphanUploads,
  {},
);

export default crons;
