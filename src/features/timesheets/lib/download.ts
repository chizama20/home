// Download for payroll (Step 9a §5.7, §8): the words around a download.
// 9a has one file, approved hours in the basic CSV, one row per person;
// formats, layouts and drafts arrive in 9b. The server builds the CSV
// text; the browser only turns it into a file.

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// After a download: "Downloaded 12 people's hours."
export const downloadedNotice = (result: { memberCount: number }) =>
  `Downloaded ${plural(result.memberCount, "person's", "people's")} hours.`;

// Said before downloading, from the period's rows: who the file leaves
// out. null when everyone is approved.
export function notApprovedText(count: number): string | null {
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
  URL.revokeObjectURL(url);
}
