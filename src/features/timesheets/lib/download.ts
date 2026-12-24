// Download for payroll (Step 9a §5.7, §8): the words around a download.
// 9a has one file, approved hours in the basic CSV, one row per person;
// formats, layouts and drafts arrive in 9b. The server builds the CSV
// text; the browser only turns it into a file.

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// After a download: "Downloaded 12 people's hours." plus any reopened
// timesheet the file leaves out.
export function downloadedNotice(result: { memberCount: number; skipped: { reopened: number } }): string {
  const main = `Downloaded ${plural(result.memberCount, "person's", "people's")} hours.`;
  const reopened = result.skipped.reopened;
  if (reopened === 0) return main;
  return `${main} ${reopened === 1 ? "1 reopened timesheet isn't" : `${reopened} reopened timesheets aren't`} in it.`;
}

// Said before downloading, from the period's rows: who the file leaves
// out. null when everyone is approved; no count when the page couldn't
// list everyone (truncated).
export function notApprovedText(count: number | null): string | null {
  if (count === null) return "People who aren't approved yet won't be in this file.";
  if (count === 0) return null;
  return count === 1
    ? "1 person isn't approved yet and won't be in this file."
    : `${count} people aren't approved yet and won't be in this file.`;
}

// Why Download is off: the file holds approved hours only.
export const NOTHING_APPROVED_TEXT = "Approve someone first. The file holds approved hours only.";

// Saves the server's CSV text as a file. Browser only.
export function saveCsv(filename: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers start the download after click() returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
