import { NO_AGENCY, type Agency } from "../../../../convex/lib/agencyPresets";

export { NO_AGENCY };

// "Org default (DWIHN)": the select's first choice.
export const defaultChoiceLabel = (agencies: readonly Agency[], defaultKey: string) => {
  const fallback = agencies.find((a) => a.key === defaultKey);
  return fallback === undefined ? "Org default" : `Org default (${fallback.shortName})`;
};

// The agencies a resident can be put on: the visible ones, plus their own
// even if it's hidden now.
export const agencyChoices = (agencies: readonly Agency[], currentKey: string | null) =>
  agencies.filter((a) => !a.hidden || a.key === currentKey);

// The Details row: "DWIHN (org default)", "OCHN", "None".
export function fundingAgencyText(agencies: readonly Agency[], defaultKey: string, key: string | null): string {
  if (key === NO_AGENCY) return "None";
  if (key === null) {
    const fallback = agencies.find((a) => a.key === defaultKey);
    return fallback === undefined ? "Org default" : `${fallback.shortName} (org default)`;
  }
  return agencies.find((a) => a.key === key)?.shortName ?? "An agency no longer listed";
}
