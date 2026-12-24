// Incident forms (Step 12, docs/step-12-phase0-domain-model.md §4.5): the
// printed document definitions, immutable code constants `key@version`,
// pinned by lib/presetPins.test.ts. 12a needs the registry (a report pins
// its form at start; an agency's incidentFormKey must name one); 12b adds
// the sections, notification rows and extra fields the print renders.
// Pure: no server imports.

export type IncidentForm = { key: string; version: number; title: string };

export const INCIDENT_FORMS: Readonly<Record<string, IncidentForm>> = {
  "lara_dwihn@1": { key: "lara_dwihn", version: 1, title: "Incident / Accident Report (LARA + DWIHN)" },
  "lara_only@1": { key: "lara_only", version: 1, title: "Incident / Accident Report (LARA)" },
  "ochn_starter@1": { key: "ochn_starter", version: 1, title: "Incident / Accident Report (LARA + CMHSP)" },
};

export const isIncidentFormKey = (key: string): boolean => Object.hasOwn(INCIDENT_FORMS, key);
