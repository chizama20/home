import {
  historyRows,
  originalTimesText,
  type PunchEditEntry,
  type PunchTimes,
} from "../lib/punch-edit";

interface PunchHistoryProps {
  // punches.get's history, newest first.
  entries: readonly PunchEditEntry[];
  // The punch as it is now (the newest entry's "after").
  current: PunchTimes;
  timeZone: string;
  homeName: (homeId: string) => string;
}

// Under Edit punch: the original times, then every admin change, newest
// first: "Ann K. · Dec 3, 9:14 AM", "Set clock-out · clock-out 3:00 PM →
// 3:40 PM", and the note.
export const PunchHistory = ({ entries, current, timeZone, homeName }: PunchHistoryProps) => {
  const original = originalTimesText(entries, timeZone);
  const rows = historyRows(entries, current, timeZone, homeName);
  return (
    <section aria-labelledby="punch-history-heading" className="space-y-2">
      <h3 id="punch-history-heading" className="text-sm font-medium">
        History
      </h3>
      {original !== null && <p className="text-xs text-muted-foreground tabular-nums">{original}</p>}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No changes yet.</p>
      ) : (
        <ol className="divide-y divide-border rounded-lg border border-border">
          {rows.map((row, i) => (
            <li key={i} className="space-y-0.5 px-3 py-2 text-sm">
              <p className="text-xs text-muted-foreground tabular-nums">
                {row.who} · {row.when}
              </p>
              <p className="break-words tabular-nums">
                <span className="font-medium">{row.action}</span>
                {row.changes.map((change) => (
                  <span key={change}> · {change}</span>
                ))}
              </p>
              <p className="text-xs break-words text-muted-foreground">&ldquo;{row.note}&rdquo;</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
