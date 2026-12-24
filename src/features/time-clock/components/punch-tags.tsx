import { Badge } from "@/components/ui/badge";
import type { TagAudience } from "../lib/clock-copy";
import { punchTagList } from "../lib/hours-layout";
import type { PunchFlags } from "../types";

// A punch row's labels (Late, Unscheduled, Missed clock-out, Edited by
// admin, Waiting for admin, or Needs check for admins): amber for what
// needs attention, neutral for facts. Nothing when there are none.
export const PunchTags = ({ flags, audience = "staff" }: { flags: PunchFlags; audience?: TagAudience }) => {
  const tags = punchTagList(flags, audience);
  if (tags.length === 0) return null;
  return (
    <ul aria-label="Labels" className="flex flex-wrap gap-1">
      {tags.map((tag) => (
        <li key={tag.label}>
          <Badge variant={tag.tone === "warning" ? "warning" : "outline"} className="font-normal">
            {tag.label}
          </Badge>
        </li>
      ))}
    </ul>
  );
};
