import { useCallback, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { addLocalDays, weekStartDate } from "../../../../convex/lib/localTime";
import { parseWeekParam, WEEK_PARAM } from "../lib/week-param";

// The viewed week, from ?week= (any day of it), shared by Shifts and My
// shifts. `today` is a local date in whichever zone the page reads weeks in.
// Moving between weeks pushes a history entry (Back steps through weeks);
// "This week" drops the param. A param that isn't a real date shows this
// week and is removed from the URL without a history entry.
export function useWeekNavigation(today: string, weekStartDay: number) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const weekParam = searchParams.get(WEEK_PARAM);
  const parsedParam = parseWeekParam(weekParam);
  const weekStart = weekStartDate(parsedParam ?? today, weekStartDay);
  const isThisWeek = weekStart === weekStartDate(today, weekStartDay);

  const urlFor = useCallback(
    (date: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (date === null) params.delete(WEEK_PARAM);
      else params.set(WEEK_PARAM, date);
      const query = params.toString();
      return query ? `${pathname}?${query}` : pathname;
    },
    [pathname, searchParams],
  );

  const cleanUrl = weekParam !== null && parsedParam === null ? urlFor(null) : null;
  useEffect(() => {
    if (cleanUrl !== null) window.history.replaceState(null, "", cleanUrl);
  }, [cleanUrl]);

  const goToWeek = (date: string | null) => window.history.pushState(null, "", urlFor(date));

  return {
    weekStart,
    isThisWeek,
    goToPrevious: () => goToWeek(addLocalDays(weekStart, -7)),
    goToNext: () => goToWeek(addLocalDays(weekStart, 7)),
    // Only adds a history entry when it changes something.
    goToThisWeek: () => {
      if (!isThisWeek || searchParams.has(WEEK_PARAM)) goToWeek(null);
    },
  };
}
