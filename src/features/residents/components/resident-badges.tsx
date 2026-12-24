import { Badge } from "@/components/ui/badge";
import type { Tone } from "../lib/resident-copy";

// A semantic badge: red for DNR, amber for allergies or a missing DNR
// status, neutral otherwise. The label always carries the meaning.
export const ToneBadge = ({ tone, children }: { tone: Tone; children: string }) => (
  <Badge variant={tone === "neutral" ? "outline" : tone}>{children}</Badge>
);
