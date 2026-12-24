import { expect, test } from "vitest";
import { AGENCY_PRESETS } from "./agencyPresets";
import { INCIDENT_FORMS } from "./incidentForms";
import { NOTE_PRESETS } from "./noteSettings";
import { presetHash } from "./settingsCore";

// Every published settings preset (all features) and incident form, by
// kind and key@version. A published version never changes and is never
// removed: ship a fix as a new version and add its pin here. Note forms
// are pinned in noteForms.test.ts.
const PINS: Record<string, string> = {
  "agencyPreset mi_agencies@1": "188fe1f4",
  "notePreset mi_afc_dwihn@1": "7a1eae92",
  "notePreset generic_afc@1": "63f05a36",
  "incidentForm lara_dwihn@1": "77a09b0b",
  "incidentForm lara_only@1": "0f8bd3f5",
  "incidentForm ochn_starter@1": "0464fc5f",
};

const published = (): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const p of AGENCY_PRESETS) out[`agencyPreset ${p.key}@${p.version}`] = presetHash(p);
  for (const p of NOTE_PRESETS) out[`notePreset ${p.key}@${p.version}`] = presetHash(p);
  for (const [ref, form] of Object.entries(INCIDENT_FORMS)) {
    out[`incidentForm ${ref}`] = presetHash({ key: form.key, version: form.version, label: form.title, values: form });
  }
  return out;
};

test("every published preset and form matches its pin; none was removed", () => {
  expect(published()).toEqual(PINS);
});
