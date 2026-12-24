import type { Tone } from "../lib/timesheet-view";

// Text color for a state that always has words too (never color alone).
export const TONE_CLASS: Record<Tone, string> = {
  success: "text-success",
  warning: "text-warning",
  neutral: "text-foreground",
  muted: "text-muted-foreground",
};
