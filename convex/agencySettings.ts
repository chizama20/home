// Settings → Organization → Funding agencies (sub-step F;
// docs/step-12-phase0-domain-model.md §3.1, §9.4). Admins only. Built on
// the shared settings layer (lib/settings.ts): save / applyPreset /
// resetToPreset each take confirmDiffCount (a stale count is CONFLICT
// "Settings changed. Review again."), and the row is materialised
// explicitly at go-live.
import { v } from "convex/values";
// internalMutation only for `materializeForOrg`, run by the go-live
// checklist (no caller identity; it checks the named admin itself).
// eslint-disable-next-line no-restricted-imports
import { internalMutation } from "./_generated/server";
import { adminMutation, adminQuery } from "./lib/access";
import { agencyFeature, residentsByAgency } from "./lib/agencies";
import { agencyList } from "./lib/agencyPresets";
import { agencyOverridesValidator, agencyValidator } from "./lib/agencyValidators";
import { appError } from "./lib/errors";

// The screen: resolved agencies, the row's state, the presets to switch
// to, and how many residents each agency funds (unset counts toward the
// default).
export const get = adminQuery({
  args: {},
  returns: v.object({
    agencies: v.array(agencyValidator),
    defaultAgencyKey: v.string(),
    materialized: v.boolean(),
    presetKey: v.string(),
    presetVersion: v.number(),
    rev: v.number(),
    // The row's sparse overrides: what save replaces.
    overrides: agencyOverridesValidator,
    presets: v.array(v.object({ key: v.string(), version: v.number(), label: v.string() })),
    // A newer version of the row's preset, when one ships.
    newerVersion: v.union(v.number(), v.null()),
    usage: v.array(v.object({ agencyKey: v.string(), residents: v.number() })),
  }),
  handler: async (ctx) => {
    const resolved = await agencyFeature.resolve(ctx, ctx.orgId);
    const row = await agencyFeature.readRow(ctx, ctx.orgId);
    const latest = agencyFeature.latest(resolved.presetKey);
    const { assigned, unset } = await residentsByAgency(ctx);
    const usage = new Map(assigned);
    usage.set(resolved.values.defaultAgencyKey, (usage.get(resolved.values.defaultAgencyKey) ?? 0) + unset);
    return {
      agencies: agencyList(resolved.values),
      defaultAgencyKey: resolved.values.defaultAgencyKey,
      materialized: resolved.materialized,
      presetKey: resolved.presetKey,
      presetVersion: resolved.presetVersion,
      rev: resolved.rev,
      overrides: row?.overrides ?? {},
      presets: agencyFeature.presets.map(({ key, version, label }) => ({ key, version, label })),
      newerVersion: latest !== undefined && latest.version > resolved.presetVersion ? latest.version : null,
      usage: [...usage].map(([agencyKey, residents]) => ({ agencyKey, residents })),
    };
  },
});

// An admin's "Confirm settings": writes the row from the default preset's
// current version; a no-op when it exists.
export const materialize = adminMutation({
  args: { confirm: v.literal(true) },
  returns: v.null(),
  handler: async (ctx) => {
    await agencyFeature.materialize(ctx);
    return null;
  },
});

export const save = adminMutation({
  args: { overrides: agencyOverridesValidator, confirmDiffCount: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await agencyFeature.save(ctx, args.overrides, args.confirmDiffCount);
    return null;
  },
});

export const applyPreset = adminMutation({
  args: { presetKey: v.string(), presetVersion: v.number(), confirmDiffCount: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await agencyFeature.applyPreset(ctx, args.presetKey, args.presetVersion, args.confirmDiffCount);
    return null;
  },
});

export const resetToPreset = adminMutation({
  args: { confirmDiffCount: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await agencyFeature.resetToPreset(ctx, args.confirmDiffCount);
    return null;
  },
});

// The go-live checklist: materialise an org's row, audited as the active
// admin it names (audit rows need an actor). A no-op when the row exists.
export const materializeForOrg = internalMutation({
  args: { orgId: v.id("orgs"), byMemberId: v.id("members") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const member = await ctx.db.get("members", args.byMemberId);
    if (member === null || member.orgId !== args.orgId || member.role !== "admin" || member.status !== "active") {
      throw appError("FORBIDDEN", "Name an active admin of this organization");
    }
    await agencyFeature.materialize({ ...ctx, orgId: args.orgId, member });
    return null;
  },
});
