// The Residents page's one URL state (Step 10 §10): at 375 px, opening a
// resident pushes ?view=resident so the phone's Back closes the sheet.
// Never an id: which resident is open is component state. A refresh
// returns to the list.

export const VIEW_PARAM = "view";
export const RESIDENT_VIEW = "resident";

// The only search params the Residents page may use (a repo test checks
// the page against this list).
export const RESIDENTS_SEARCH_PARAMS: readonly string[] = [VIEW_PARAM];

export const isResidentView = (params: { get: (key: string) => string | null }) =>
  params.get(VIEW_PARAM) === RESIDENT_VIEW;

// The URL with the sheet open or closed, keeping any other params.
export function residentViewUrl(pathname: string, search: string, open: boolean): string {
  const params = new URLSearchParams(search);
  if (open) params.set(VIEW_PARAM, RESIDENT_VIEW);
  else params.delete(VIEW_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
