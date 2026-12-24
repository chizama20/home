// Home name and address rules, shared by homes.create/update (server) and the
// home form (client) so both enforce the same thing. Keep this module free of
// server imports so it can be bundled into the Next.js app.

export const HOME_NAME_MIN = 2;
export const HOME_NAME_MAX = 80;
export const HOME_ADDRESS_MAX = 200;

// Error message for an invalid home name, or null when valid.
// Expects the name already trimmed.
export function validateHomeName(name: string): string | null {
  if (name.length < HOME_NAME_MIN || name.length > HOME_NAME_MAX) {
    return `Home name must be ${HOME_NAME_MIN}–${HOME_NAME_MAX} characters`;
  }
  return null;
}

// Error message for an invalid address, or null when valid.
// Expects the address already trimmed.
export function validateHomeAddress(address: string): string | null {
  if (address.length > HOME_ADDRESS_MAX) {
    return `Address must be ${HOME_ADDRESS_MAX} characters or fewer`;
  }
  return null;
}

// Facility details (sub-step F, docs/step-12-phase0-domain-model.md §3.2):
// admin-only facts about a home, read by Steps 11 and 12.
export const LICENSE_NUMBER_MAX = 30;
export const FACILITY_PHONE_MAX = 30;
export const LICENSEE_NAME_MAX = 80;
export const LICENSED_CAPACITY_MIN = 1;
export const LICENSED_CAPACITY_MAX = 20;

export type FacilityTextField = "licenseNumber" | "phone" | "licenseeName" | "localPolicePhone";

export const FACILITY_TEXT_MAX: Record<FacilityTextField, number> = {
  licenseNumber: LICENSE_NUMBER_MAX,
  phone: FACILITY_PHONE_MAX,
  licenseeName: LICENSEE_NAME_MAX,
  localPolicePhone: FACILITY_PHONE_MAX,
};

// Error message for a licensed capacity, or null when valid.
export function validateLicensedCapacity(capacity: number): string | null {
  return Number.isInteger(capacity) && capacity >= LICENSED_CAPACITY_MIN && capacity <= LICENSED_CAPACITY_MAX
    ? null
    : `Enter a number from ${LICENSED_CAPACITY_MIN} to ${LICENSED_CAPACITY_MAX}`;
}
