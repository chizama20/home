// The home form's checks come from convex/lib/homeRules.ts, the same rules
// homes.create / homes.update enforce on the server.
export {
  HOME_ADDRESS_MAX,
  HOME_NAME_MAX,
  validateHomeAddress,
  validateHomeName,
} from "../../../convex/lib/homeRules";

// What homes.create / homes.update take, minus orgId (and homeId).
export type HomeInput = { name: string; timezone: string; address?: string };
