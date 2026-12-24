// Payroll CSV (Step 9a: the generic per-period file,
// docs/step-9-phase0-domain-model.md §2.4, §8.1). Pure; the server builds
// the text and the browser only turns it into a download.
//
// Cells are typed. `text` is anything a person typed (names, payroll IDs,
// codes) and gets CSV-injection escaping; `value` is what the app generates
// (dates, hours) and is never prefixed, so "-" never turns up in front of a
// number a payroll importer must parse.
import { appError } from "./errors";
import { formatHundredths, roundedFigures } from "./timesheetMath";

// Any layout; unreachable at Precious AFC's scale (~2,900 at the most
// detailed layout).
export const EXPORT_MAX_ROWS = 10_000;

export type CsvCell = { text: string } | { value: string };

// Characters a spreadsheet may read as the start of a formula (OWASP CSV
// Injection).
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

// One cell: a typed text cell starting with a formula character gets a
// leading ', then any cell with a comma, quote or line break is quoted with
// its quotes doubled (RFC 4180).
export function csvCell(cell: CsvCell): string {
  const raw = "text" in cell ? (FORMULA_START.test(cell.text) ? `'${cell.text}` : cell.text) : cell.value;
  return NEEDS_QUOTES.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

// The file text: CRLF line endings (RFC 4180), one after every row. `bom`
// adds a UTF-8 byte order mark so Excel reads accented names correctly; the
// generic format uses it. Before 9a ships, confirm Gusto Smart Import and
// QuickBooks Online accept it; if either doesn't, drop it and accept
// Excel's mis-rendering of accented names (§2.4).
export function toCsv(rows: readonly (readonly CsvCell[])[], options: { bom: boolean }): string {
  if (rows.length > EXPORT_MAX_ROWS) {
    throw appError("VALIDATION", "Too many rows. Download one home at a time.");
  }
  const body = rows.map((row) => `${row.map(csvCell).join(",")}\r\n`).join("");
  return options.bom ? `\uFEFF${body}` : body;
}

// First and last name for the file: the user's own fields when set, else
// `name` split at its last space.
export function exportName(user: {
  firstName?: string;
  lastName?: string;
  name?: string;
}): { firstName: string; lastName: string } {
  if (user.firstName !== undefined || user.lastName !== undefined) {
    return { firstName: user.firstName?.trim() ?? "", lastName: user.lastName?.trim() ?? "" };
  }
  const name = user.name?.trim() ?? "";
  const space = name.lastIndexOf(" ");
  return space === -1
    ? { firstName: name, lastName: "" }
    : { firstName: name.slice(0, space).trim(), lastName: name.slice(space + 1) };
}

export type GenericExportPerson = {
  payrollId: string | null;
  firstName: string;
  lastName: string;
  regularMs: number;
  overtimeMs: number;
};

const GENERIC_HEADER = [
  "Payroll ID",
  "First name",
  "Last name",
  "Period start",
  "Period end",
  "Regular hours",
  "Overtime hours",
  "Total hours",
];

// The generic file, one row per person in the given order, after the
// header. Hours are 2 decimals from integer hundredths, and total is
// regular + overtime as rounded. Payroll ID is blank until set (9b).
export function genericRows(input: {
  periodStart: string;
  periodEnd: string;
  people: readonly GenericExportPerson[];
}): CsvCell[][] {
  return [
    GENERIC_HEADER.map((title) => ({ value: title })),
    ...input.people.map((person) => {
      const hours = roundedFigures(person.regularMs, person.overtimeMs);
      return [
        { text: person.payrollId ?? "" },
        { text: person.firstName },
        { text: person.lastName },
        { value: input.periodStart },
        { value: input.periodEnd },
        { value: formatHundredths(hours.regular) },
        { value: formatHundredths(hours.overtime) },
        { value: formatHundredths(hours.total) },
      ];
    }),
  ];
}

// "timesheets-2027-01-01-to-2027-01-15.csv".
export function exportFilename(period: { start: string; end: string }): string {
  return `timesheets-${period.start}-to-${period.end}.csv`;
}
