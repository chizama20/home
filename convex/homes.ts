import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { adminMutation, getOwned, orgQuery } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { validateHomeAddress, validateHomeName } from "./lib/homeRules";
import { assertNoUpcomingShifts } from "./lib/shifts";
import { canonicalizeTimezone } from "./lib/timezones";

// An org has a handful of homes; create enforces this cap, so every scan of
// active homes bounded by it sees them all.
const MAX_HOMES = 100;

const homeFields = {
  name: v.string(),
  timezone: v.string(),
  address: v.optional(v.string()),
};

type OrgCtx = QueryCtx & { orgId: Id<"orgs"> };

// Trims and validates create/update input. Blank address means none.
function cleanHomeInput(input: {
  name: string;
  timezone: string;
  address?: string;
}): { name: string; timezone: string; address?: string } {
  const name = input.name.trim();
  const nameError = validateHomeName(name);
  if (nameError !== null) {
    throw appError("VALIDATION", nameError, "name");
  }
  const timezone = canonicalizeTimezone(input.timezone);
  if (timezone === null) {
    throw appError(
      "VALIDATION",
      "Choose a valid time zone (e.g. America/Detroit)",
      "timezone",
    );
  }
  const address = input.address?.trim();
  const addressError =
    address === undefined ? null : validateHomeAddress(address);
  if (addressError !== null) {
    throw appError("VALIDATION", addressError, "address");
  }
  return {
    name,
    timezone,
    ...(address ? { address } : {}),
  };
}

// Up to `limit` active homes in the caller's org.
async function getActiveHomes(
  ctx: OrgCtx,
  limit: number,
): Promise<Doc<"homes">[]> {
  return await ctx.db
    .query("homes")
    .withIndex("by_orgId_and_archivedAt", (q) =>
      q.eq("orgId", ctx.orgId).eq("archivedAt", undefined),
    )
    .take(limit);
}

// getOwned, plus archived homes are NOT_FOUND.
async function getActiveHome(
  ctx: OrgCtx,
  homeId: Id<"homes">,
): Promise<Doc<"homes">> {
  const home = await getOwned(ctx, "homes", homeId);
  if (home.archivedAt !== undefined) {
    throw appError("NOT_FOUND", "Not found");
  }
  return home;
}

// Active home names are unique per org, case-insensitively.
function assertNameAvailable(
  activeHomes: Doc<"homes">[],
  name: string,
  exceptHomeId?: Id<"homes">,
): void {
  const nameLower = name.toLowerCase();
  const duplicate = activeHomes.some(
    (h) => h._id !== exceptHomeId && h.name.toLowerCase() === nameLower,
  );
  if (duplicate) {
    throw appError(
      "CONFLICT",
      "A home with that name already exists",
      "name",
    );
  }
}

// What the audit log records about a home.
function snapshot(home: Doc<"homes">) {
  return {
    name: home.name,
    timezone: home.timezone,
    address: home.address,
    archivedAt: home.archivedAt,
  };
}

// Active homes in the caller's org, sorted by name. Any member.
export const list = orgQuery({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("homes"),
      name: v.string(),
      timezone: v.string(),
      address: v.optional(v.string()),
    }),
  ),
  handler: async (ctx) => {
    const homes = await getActiveHomes(ctx, MAX_HOMES);
    return homes
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((home) => ({
        _id: home._id,
        name: home.name,
        timezone: home.timezone,
        address: home.address,
      }));
  },
});

// One active home in the caller's org. Any member.
export const get = orgQuery({
  args: { homeId: v.id("homes") },
  returns: v.object({
    _id: v.id("homes"),
    name: v.string(),
    timezone: v.string(),
    address: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const home = await getActiveHome(ctx, args.homeId);
    return {
      _id: home._id,
      name: home.name,
      timezone: home.timezone,
      address: home.address,
    };
  },
});

export const create = adminMutation({
  args: homeFields,
  returns: v.id("homes"),
  handler: async (ctx, args) => {
    const fields = cleanHomeInput(args);
    const activeHomes = await getActiveHomes(ctx, MAX_HOMES);
    if (activeHomes.length >= MAX_HOMES) {
      throw appError(
        "CONFLICT",
        "This org has reached the maximum number of homes",
      );
    }
    assertNameAvailable(activeHomes, fields.name);
    const homeId = await ctx.db.insert("homes", {
      orgId: ctx.orgId,
      ...fields,
    });
    await writeAudit(ctx, {
      action: "homes.create",
      table: "homes",
      docId: homeId,
      after: fields,
    });
    return homeId;
  },
});

export const update = adminMutation({
  args: { homeId: v.id("homes"), ...homeFields },
  returns: v.null(),
  handler: async (ctx, args) => {
    const home = await getActiveHome(ctx, args.homeId);
    const fields = cleanHomeInput(args);
    assertNameAvailable(
      await getActiveHomes(ctx, MAX_HOMES),
      fields.name,
      home._id,
    );
    // Explicit undefined clears a removed address.
    await ctx.db.patch("homes", home._id, {
      name: fields.name,
      timezone: fields.timezone,
      address: fields.address,
    });
    await writeAudit(ctx, {
      action: "homes.update",
      table: "homes",
      docId: home._id,
      before: snapshot(home),
      // address: fields.address overrides snapshot — cleanHomeInput omits the
      // key when blank, so without this the old address would survive a clear.
      after: { ...snapshot(home), ...fields, address: fields.address },
    });
    return null;
  },
});

// Soft-deletes a home. An org always keeps at least one active home, and a
// home with a shift that hasn't ended, or with someone still clocked in
// there (scheduled or not; Step 8a), or with a current resident (Step 10a),
// can't be archived (CONFLICT; PLAN.md §11, Dec 21; lib/shifts.ts
// assertNoUpcomingShifts).
export const archive = adminMutation({
  args: { homeId: v.id("homes") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const home = await getOwned(ctx, "homes", args.homeId);
    if (home.archivedAt !== undefined) {
      throw appError("CONFLICT", "This home is already archived");
    }
    const activeHomes = await getActiveHomes(ctx, 2);
    if (activeHomes.length < 2) {
      throw appError("CONFLICT", "You can't archive your last home");
    }
    const now = Date.now();
    await assertNoUpcomingShifts(ctx, home._id, now);
    // Residents first (Step 10a, §3.7): a home with a current resident
    // can't be archived.
    const resident = await ctx.db
      .query("residents")
      .withIndex("by_homeId_and_status_and_lastName", (q) =>
        q.eq("homeId", home._id).eq("status", "current"),
      )
      .first();
    if (resident !== null) {
      throw appError("CONFLICT", "Move this home's residents first.");
    }
    await ctx.db.patch("homes", home._id, { archivedAt: now });
    await writeAudit(ctx, {
      action: "homes.archive",
      table: "homes",
      docId: home._id,
      before: snapshot(home),
    });
    return null;
  },
});
