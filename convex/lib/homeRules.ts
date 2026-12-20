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
