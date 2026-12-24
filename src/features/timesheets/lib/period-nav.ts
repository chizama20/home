// Where the Timesheets page is (Step 9a §5.2, §11a): the pay period and
// person in the URL, moving between periods, and the clock its queries
// take. Pure, so the screen stays thin.

import { isLocalDate, localDateString, weekStartDate } from "../../../../convex/lib/localTime";
import { nextPeriod, previousPeriod, type Period, type PeriodRule } from "../../../../convex/lib/payPeriods";

const QUARTER_MS = 15 * 60_000;

// The `now15` the timesheet queries take: the client clock rounded down to
// 15 minutes, so a subscription is replaced at most four times an hour.
export const toQuarter = (ms: number) => Math.floor(ms / QUARTER_MS) * QUARTER_MS;

// ?period=2027-01-01 (a period's first day) and ?person=<member id>. No
// period: the most recent one that has ended.
export const PERIOD_PARAM = "period";
export const PERSON_PARAM = "person";

export type TimesheetsPlace = { period: string | null; person: string | null };

// The place in a URL. A period that isn't a date is dropped (the server
// refuses anything that isn't a period start, which the page shows).
export function placeFromParams(params: { get: (name: string) => string | null }): TimesheetsPlace {
  const period = params.get(PERIOD_PARAM);
  const person = params.get(PERSON_PARAM);
  return {
    period: period !== null && isLocalDate(period) ? period : null,
    person: person !== null && person !== "" ? person : null,
  };
}

// "/acme/time/timesheets?period=2027-01-01&person=…". A person needs a
// period, so a person without one isn't written.
export function placeHref(pathname: string, place: TimesheetsPlace): string {
  const params = new URLSearchParams();
  if (place.period !== null) {
    params.set(PERIOD_PARAM, place.period);
    if (place.person !== null) params.set(PERSON_PARAM, place.person);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

// The first days of the periods either side, under the org's rules.
export function neighbourStarts(rules: readonly PeriodRule[], period: Period): { previous: string; next: string } {
  return { previous: previousPeriod(rules, period).start, next: nextPeriod(rules, period).start };
}

// The org week a shift falls in (its home's day), where "Add clock-in"
// opens so the form offers that shift.
export const weekOfShift = (shift: { startsAt: number; timezone: string }, weekStartDay: number) =>
  weekStartDate(localDateString(shift.startsAt, shift.timezone), weekStartDay);
