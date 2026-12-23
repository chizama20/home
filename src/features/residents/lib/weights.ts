import { cleanPounds, POUNDS_MAX, POUNDS_MIN, validateMeasuredOn } from "../../../../convex/lib/residentDocumentRules";
import { calendarDate } from "./resident-copy";

// Monthly weights (Step 10b, spec §3.5). The checks are the server's own
// (convex/lib/residentDocumentRules.ts), so the form and the server agree.

export { POUNDS_MAX, POUNDS_MIN };

// The form's checks: a number in range, a date between the first move-in
// and today. Returns the rounded pounds when everything is fine.
export function weightErrors(
  values: { pounds: string; measuredOn: string },
  firstAdmittedOn: string,
  today: string,
): { errors: { pounds?: string; measuredOn?: string }; pounds: number | null } {
  const errors: { pounds?: string; measuredOn?: string } = {};
  const text = values.pounds.trim();
  const checkedPounds = cleanPounds(text === "" ? Number.NaN : Number(text));
  if (!checkedPounds.ok) errors.pounds = checkedPounds.message;
  const checkedDate = validateMeasuredOn(values.measuredOn, firstAdmittedOn, today);
  if (!checkedDate.ok) errors.measuredOn = checkedDate.message;
  return { errors, pounds: checkedPounds.ok ? checkedPounds.value : null };
}

// "182.4 lb".
export const poundsText = (pounds: number) => `${pounds.toFixed(1).replace(/\.0$/, "")} lb`;

// A list row: "182.4 lb · Dec 3, 2026".
export const weightLine = (weight: { pounds: number; measuredOn: string }) =>
  `${poundsText(weight.pounds)} · ${calendarDate(weight.measuredOn)}`;
