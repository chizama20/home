import { describe, expect, test } from "vitest";
import {
  csvCell,
  type CsvCell,
  EXPORT_MAX_ROWS,
  exportFilename,
  exportName,
  genericRows,
  toCsv,
} from "./payrollExport";

const HOUR = 60 * 60 * 1000;

describe("csvCell", () => {
  test("RFC 4180: commas, quotes and line breaks are quoted, quotes doubled", () => {
    expect(csvCell({ text: "Maple House" })).toBe("Maple House");
    expect(csvCell({ text: "Doe, Jane" })).toBe('"Doe, Jane"');
    expect(csvCell({ text: 'Jane "JJ" Doe' })).toBe('"Jane ""JJ"" Doe"');
    expect(csvCell({ text: "two\nlines" })).toBe('"two\nlines"');
    expect(csvCell({ value: "a,b" })).toBe('"a,b"');
  });

  test("typed text starting with a formula character gets a leading '", () => {
    expect(csvCell({ text: "=SUM(A1:A9)" })).toBe("'=SUM(A1:A9)");
    expect(csvCell({ text: "-Ann" })).toBe("'-Ann");
    expect(csvCell({ text: "+1" })).toBe("'+1");
    expect(csvCell({ text: "@cmd" })).toBe("'@cmd");
    expect(csvCell({ text: "\tx" })).toBe("'\tx");
    expect(csvCell({ text: "\rx" })).toBe("\"'\rx\"");
    expect(csvCell({ text: '=HYPERLINK("x","y")' })).toBe('"\'=HYPERLINK(""x"",""y"")"');
    expect(csvCell({ text: "Ann-Marie" })).toBe("Ann-Marie");
  });

  test("app-generated values are never prefixed", () => {
    expect(csvCell({ value: "-1.00" })).toBe("-1.00");
    expect(csvCell({ value: "2027-01-01" })).toBe("2027-01-01");
    expect(csvCell({ value: "86.50" })).toBe("86.50");
  });
});

describe("toCsv", () => {
  const rows: CsvCell[][] = [
    [{ value: "a" }, { value: "b" }],
    [{ text: "Zoë" }, { value: "1.00" }],
  ];

  test("CRLF after every row; a UTF-8 BOM only when asked (the generic format)", () => {
    expect(toCsv(rows, { bom: false })).toBe("a,b\r\nZoë,1.00\r\n");
    expect(toCsv(rows, { bom: true })).toBe("\uFEFFa,b\r\nZoë,1.00\r\n");
  });

  test(`more than ${EXPORT_MAX_ROWS} rows is refused`, () => {
    const many = Array.from({ length: EXPORT_MAX_ROWS + 1 }, () => [{ value: "x" }]);
    expect(() => toCsv(many, { bom: true })).toThrow(
      expect.objectContaining({ data: expect.objectContaining({ code: "VALIDATION" }) }),
    );
    expect(() => toCsv(many.slice(1), { bom: true })).not.toThrow();
  });
});

describe("genericRows", () => {
  test("one row per person after the header; hours from hundredths, total = regular + overtime", () => {
    const rows = genericRows({
      periodStart: "2027-01-01",
      periodEnd: "2027-01-15",
      people: [
        { payrollId: "1042", firstName: "Jane", lastName: "Doe", regularMs: 80 * HOUR, overtimeMs: 6.5 * HOUR },
        { payrollId: null, firstName: "=cmd", lastName: "-Lee", regularMs: 18_000, overtimeMs: 18_000 },
      ],
    });
    expect(toCsv(rows, { bom: false })).toBe(
      [
        "Payroll ID,First name,Last name,Period start,Period end,Regular hours,Overtime hours,Total hours",
        "1042,Jane,Doe,2027-01-01,2027-01-15,80.00,6.50,86.50",
        ",'=cmd,'-Lee,2027-01-01,2027-01-15,0.01,0.01,0.02",
        "",
      ].join("\r\n"),
    );
  });
});

describe("exportName", () => {
  test("uses first and last name when set, else splits name at the last space", () => {
    expect(exportName({ firstName: "Jane", lastName: "Doe", name: "X Y" })).toEqual({ firstName: "Jane", lastName: "Doe" });
    expect(exportName({ firstName: "Cher" })).toEqual({ firstName: "Cher", lastName: "" });
    expect(exportName({ name: "Mary Ann Smith" })).toEqual({ firstName: "Mary Ann", lastName: "Smith" });
    expect(exportName({ name: "Prince" })).toEqual({ firstName: "Prince", lastName: "" });
    expect(exportName({})).toEqual({ firstName: "", lastName: "" });
  });
});

describe("exportFilename", () => {
  test("names the period's dates", () => {
    expect(exportFilename({ start: "2027-01-01", end: "2027-01-15" })).toBe(
      "timesheets-2027-01-01-to-2027-01-15.csv",
    );
  });
});
