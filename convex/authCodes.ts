// Shared by the email code sender (server) and the code fields (client), so
// the length and expiry the screens describe always match what is sent.
// No server imports: this file is bundled into the client.
export const AUTH_CODE_LENGTH = 8;
export const AUTH_CODE_TTL_MINUTES = 15;
