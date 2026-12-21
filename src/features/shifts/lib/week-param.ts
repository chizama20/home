import { isLocalDate } from "../../../../convex/lib/localTime";

// The viewed week lives in the URL (?week=YYYY-MM-DD, any day of the week)
// so it can be shared and survives a refresh. No param means this week.
export const WEEK_PARAM = "week";

// Years outside this range are typos, not schedules.
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

// The param's date, or null when it's missing, not a real date, or outside
// 2000–2100.
export function parseWeekParam(value: string | null | undefined): string | null {
  if (value == null || !isLocalDate(value)) return null;
  const year = Number(value.slice(0, 4));
  return year >= MIN_YEAR && year <= MAX_YEAR ? value : null;
}
