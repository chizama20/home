// Time zones offered when adding or editing a home. Values are canonical IANA
// names, the only form homes.create / homes.update accept.
export const DEFAULT_TIMEZONE = "America/Detroit";

export const TIMEZONE_OPTIONS = [
  { value: "America/Detroit", label: "Eastern (Detroit)" },
  { value: "America/New_York", label: "Eastern (New York)" },
  { value: "America/Chicago", label: "Central (Chicago)" },
  { value: "America/Denver", label: "Mountain (Denver)" },
  { value: "America/Phoenix", label: "Mountain, no daylight saving (Phoenix)" },
  { value: "America/Los_Angeles", label: "Pacific (Los Angeles)" },
  { value: "America/Anchorage", label: "Alaska (Anchorage)" },
  { value: "Pacific/Honolulu", label: "Hawaii (Honolulu)" },
] as const;

// The friendly label for a zone; zones outside the list show their IANA name.
export const timezoneLabel = (zone: string): string =>
  TIMEZONE_OPTIONS.find((option) => option.value === zone)?.label ?? zone;

// The picker's options, keeping a saved zone that isn't in the list so editing
// a home never silently changes its time zone.
export const timezoneOptionsFor = (
  current: string,
): readonly { value: string; label: string }[] =>
  TIMEZONE_OPTIONS.some((option) => option.value === current)
    ? TIMEZONE_OPTIONS
    : [...TIMEZONE_OPTIONS, { value: current, label: current }];
