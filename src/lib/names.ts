// How people are named in short spaces, shared across features.

// "Jane D." (shared tablets: who is about to clock in, "Are you Jane D.?").
// "Jane" alone, or "you" with no name.
export function shortName(name: string | null): string {
  if (name === null || name.trim() === "") return "you";
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last === undefined ? first : `${first} ${last.charAt(0).toUpperCase()}.`;
}
