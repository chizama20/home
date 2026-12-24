// Zone validation for homes (PLAN.md §6). Store UTC ms; a home's IANA zone
// decides what day it is there. Never compute day boundaries in UTC.

// Zones the runtime lists as primary IDs. Aliases (US/Eastern) and
// abbreviations (EST) are never in this list, on V8 or JavaScriptCore.
const SUPPORTED_ZONES = new Set(Intl.supportedValuesOf("timeZone"));

// Returns the canonical IANA zone name, or null if the zone is invalid or
// non-canonical (alias, wrong case, abbreviation). The resolvedOptions
// round-trip alone isn't enough: newer engines echo aliases back unchanged.
export function canonicalizeTimezone(zone: string): string | null {
  try {
    const canonical = new Intl.DateTimeFormat("en-US", { timeZone: zone })
      .resolvedOptions().timeZone;
    return canonical === zone && SUPPORTED_ZONES.has(canonical)
      ? canonical
      : null;
  } catch {
    return null;
  }
}
