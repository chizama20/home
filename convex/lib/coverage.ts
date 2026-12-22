// Coverage gaps for the time-off approve dialog (Step 7b, docs/step-7-
// phase0-domain-model.md §5.4). Pure; never blocks anything.
//
// A coverage gap is a stretch of time inside a shift that approval would
// open, at that shift's home, during which no other shift at that home has
// anyone assigned. Shifts of any status count as cover (a draft too); the
// shifts being opened and open shifts don't. Touching or overlapping gaps
// at one home are merged (back-to-back opened shifts read as one gap).
// Blind spots (accepted): it looks only inside the opened shifts, and knows
// nothing about residents, qualifications or minimum staffing.

type CoverShift<S extends string, H extends string> = {
  _id: S;
  homeId: H;
  memberId?: string;
  startsAt: number;
  endsAt: number;
};

export type CoverageGap<H extends string> = { homeId: H; startsAt: number; endsAt: number };

// `opening`: the shifts approval would open. `homeShifts`: every shift at
// their homes around that time (they may include `opening` themselves,
// which are skipped). Gaps sorted by home order of first appearance, then
// by time.
export function coverageGaps<S extends string, H extends string>(
  opening: readonly CoverShift<S, H>[],
  homeShifts: readonly CoverShift<S, H>[],
): CoverageGap<H>[] {
  const openingIds = new Set<string>(opening.map((s) => s._id));
  const byHome = new Map<H, { startsAt: number; endsAt: number }[]>();
  for (const shift of opening) {
    const covers = homeShifts
      .filter(
        (s) =>
          s.homeId === shift.homeId &&
          s.memberId !== undefined &&
          !openingIds.has(s._id) &&
          s.startsAt < shift.endsAt &&
          shift.startsAt < s.endsAt,
      )
      .sort((a, b) => a.startsAt - b.startsAt);
    const gaps = byHome.get(shift.homeId) ?? [];
    let cursor = shift.startsAt;
    for (const cover of covers) {
      if (cover.startsAt > cursor) gaps.push({ startsAt: cursor, endsAt: Math.min(cover.startsAt, shift.endsAt) });
      cursor = Math.max(cursor, cover.endsAt);
      if (cursor >= shift.endsAt) break;
    }
    if (cursor < shift.endsAt) gaps.push({ startsAt: cursor, endsAt: shift.endsAt });
    byHome.set(shift.homeId, gaps);
  }
  const result: CoverageGap<H>[] = [];
  for (const [homeId, gaps] of byHome) {
    const merged: { startsAt: number; endsAt: number }[] = [];
    for (const gap of [...gaps].sort((a, b) => a.startsAt - b.startsAt)) {
      const last = merged[merged.length - 1];
      if (last !== undefined && gap.startsAt <= last.endsAt) {
        last.endsAt = Math.max(last.endsAt, gap.endsAt);
      } else {
        merged.push({ ...gap });
      }
    }
    for (const gap of merged) result.push({ homeId, ...gap });
  }
  return result;
}
